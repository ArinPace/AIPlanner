import AppKit
import WebKit
extension FlowMac {
 func runSelfTest()async {
  let resultPath=ProcessInfo.processInfo.environment["FLOW_MAC_TEST_REPORT"] ?? "/tmp/flow-native-mac-self-test.json"
  let watchdog=Task {try? await Task.sleep(for:.seconds(35));guard !Task.isCancelled else{return};try? Data("{\"passed\":false,\"error\":\"Streaming self-test timed out\"}".utf8).write(to:URL(fileURLWithPath:resultPath));exit(1)}
  var report:[String:Any]=[:]
  do {
   let host=MacChatHost(account:"isolated-self-test",owner:self,store:.nonPersistent(),start:nil)
   let config=host.browser.configuration;config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"plannerNative")
   let testWindow=NSWindow(contentRect:NSRect(x:0,y:0,width:800,height:700),styleMask:[.titled,.resizable],backing:.buffered,defer:false)
   testWindow.title="Flow streaming test (temporary)"
   let root=NSView(frame:NSRect(x:0,y:0,width:800,height:700));testWindow.contentView=root
   let view=host.browser;host.container.frame=NSRect(x:400,y:0,width:400,height:700);host.container.isHidden=false;root.addSubview(host.container);host.layout();testWindow.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
   view.loadHTMLString("<html><body><button id='wake'>Click to wake</button><video id='remote' autoplay playsinline muted></video></body></html>",baseURL:URL(string:"https://example.invalid"))
   for _ in 0..<100 {if !view.isLoading,let ok=try? await view.evaluateJavaScript("!!document.getElementById('wake')"),ok as? Bool==true{break};try await Task.sleep(for:.milliseconds(50))}
   let stream=#"""
   return await (async()=>{
    if(typeof RTCPeerConnection!=='function')throw Error('WebRTC is missing');
    const a=new RTCPeerConnection(),b=new RTCPeerConnection();const errors=[];
    const candidates=new Map([[a,[]],[b,[]]]);const forward=(other,e)=>{if(!e.candidate)return;if(!other.remoteDescription)candidates.get(other).push(e.candidate);else other.addIceCandidate(e.candidate).catch(x=>errors.push(x.name))};a.onicecandidate=e=>forward(b,e);b.onicecandidate=e=>forward(a,e);
    const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;const ctx=canvas.getContext('2d');let frame=0;const timer=setInterval(()=>{ctx.fillStyle=frame++%2?'#0066ff':'#ff9900';ctx.fillRect(0,0,160,90)},50);
    const input=canvas.captureStream(15);for(const t of input.getTracks())a.addTrack(t,input);
    const remote=document.getElementById('remote');b.ontrack=e=>{remote.srcObject=e.streams[0];remote.play().catch(()=>{})};
    let wakeClicks=0;document.getElementById('wake').onclick=()=>{wakeClicks++};document.getElementById('wake').click();
    await a.setLocalDescription(await a.createOffer());await b.setRemoteDescription(a.localDescription);await b.setLocalDescription(await b.createAnswer());await a.setRemoteDescription(b.localDescription);for(const p of [a,b])for(const c of candidates.get(p))await p.addIceCandidate(c);
    for(let i=0;i<150;i++){if(remote.readyState>=2&&remote.videoWidth>0)break;await new Promise(r=>setTimeout(r,100))}
    const result={rtc:typeof RTCPeerConnection,mediaSource:typeof MediaSource,secure:isSecureContext,wakeClicks,receivedVideo:remote.readyState>=2&&remote.videoWidth===160,connection:a.connectionState,videoWidth:remote.videoWidth,videoHeight:remote.videoHeight,errors};
    clearInterval(timer);input.getTracks().forEach(t=>t.stop());a.close();b.close();return result;
   })();
   """#
   let streamResult=try await view.callAsyncJavaScript(stream,arguments:[:],in:nil,contentWorld:.page) as? [String:Any] ?? [:];report["stream"]=streamResult
   let bridge=try await view.callAsyncJavaScript("try{await window.webkit.messageHandlers.plannerNative.postMessage({action:'openExternalLink',url:'https://example.invalid'});return false}catch{return true}",arguments:[:],in:nil,contentWorld:.page) as? Bool ?? false;report["untrustedBridgeRejected"]=bridge
   let opened=try await view.evaluateJavaScript("window.__fixturePopup=window.open('about:blank');!!window.__fixturePopup") as? Bool ?? false
   for _ in 0..<40{if host.popups.count==1{break};try await Task.sleep(for:.milliseconds(50))}
   guard let popup=host.popups.last else{throw NativeError("The sign-in popup was not embedded.")}
   let opener=try await popup.evaluateJavaScript("!!window.opener") as? Bool ?? false
   let sameStore=popup.configuration.websiteDataStore === view.configuration.websiteDataStore
   report["embeddedPopup"]=["opened":opened,"originalOpener":opener,"sameWebsiteStore":sameStore]
   var layouts:[[String:Any]]=[]
   for width in [320.0,386.0,600.0]{host.container.frame=NSRect(x:0,y:0,width:width,height:500);host.layout();try await Task.sleep(for:.milliseconds(100));let inner=try await view.evaluateJavaScript("innerWidth") as? Double ?? 0;layouts.append(["width":width,"innerWidth":inner,"fits":abs(inner-width)<1&&abs(popup.frame.width-width)<1])}
   report["layouts"]=layouts;host.closePopup();report["passed"]=opened&&opener&&sameStore&&host.popups.isEmpty&&bridge&&streamResult["receivedVideo"] as? Bool==true&&layouts.allSatisfy{$0["fits"] as? Bool==true}
   testWindow.orderOut(nil)
  }catch{report["passed"]=false;report["error"]=(error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription}
  watchdog.cancel();try? JSONSerialization.data(withJSONObject:report,options:.prettyPrinted).write(to:URL(fileURLWithPath:resultPath));exit(report["passed"] as? Bool==true ? 0:1)
 }
}

// Opt-in metadata only: never reads page text, inputs, cookies or credentials.
extension FlowMac {
 func startNativeDiagnostics(){
  guard CommandLine.arguments.contains("--diagnose-cloud-browser") else{return}
  Task{@MainActor [weak self] in
   for _ in 0..<600 {
    try? await Task.sleep(for:.seconds(1));guard let self else{return}
    var report:[String:Any] = ["windowVisible":self.window.isVisible,"windowMiniaturized":self.window.isMiniaturized,"applicationActive":NSApp.isActive,"applicationHidden":NSApp.isHidden,"sidebarVisible":self.chat?.container.isHidden==false]
    if let host=self.chat {
     let script=#"""
     ({rtc:typeof RTCPeerConnection,mediaSource:typeof MediaSource,host:location.hostname,secure:isSecureContext,sleeping:[...document.querySelectorAll('[role=tabpanel]')].some(n=>/Computer is sleeping/.test(n.innerText)),videos:[...document.querySelectorAll('video')].map(v=>({ready:v.readyState,width:v.videoWidth,height:v.videoHeight,paused:v.paused,error:v.error?.code||null}))})
     """#
     report["provider"]=(try? await host.currentBrowser.evaluateJavaScript(script)) ?? NSNull()
    }
    let u=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("FlowNativeCloudBrowser.json")
    try? JSONSerialization.data(withJSONObject:report,options:.prettyPrinted).write(to:u,options:.atomic)
   }
  }
 }
}
