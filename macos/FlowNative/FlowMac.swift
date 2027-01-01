import AppKit
import WebKit
import UserNotifications
import UniformTypeIdentifiers

private let origin=AppConfiguration.origin
private let stateDefaults=UserDefaults(suiteName:"com.arinpace.flow.mac.state")!
private func json(_ value:Any)->String {String(data:(try? JSONSerialization.data(withJSONObject:value,options:[.fragmentsAllowed,.sortedKeys])) ?? Data("null".utf8),encoding:.utf8)!}
private func conversation(_ raw:String?)->URL? {
 guard let raw,let u=URL(string:raw),u.scheme=="https",u.host=="chatgpt.com",u.user==nil,u.password==nil,u.query==nil,u.fragment==nil,u.path.range(of:#"^/(?:(?:g/[A-Za-z0-9_-]+/)?c/[A-Za-z0-9_-]+|local/[a-fA-F0-9-]{36})$"#,options:.regularExpression) != nil else{return nil};return u
}
@MainActor private enum ProviderScripts {
 static let all:[String:String] = {guard let u=Bundle.main.url(forResource:"ProviderScripts",withExtension:"json"),let d=try? Data(contentsOf:u),let scripts=try? JSONDecoder().decode([String:String].self,from:d) else{fatalError("Missing provider scripts")};return scripts}()
 static func script(_ name:String)->String{all[name]!}
}
final class SidebarRoot:NSView {override var isFlipped:Bool{true}}
@MainActor final class FlowMac:NSObject,NSApplicationDelegate,WKScriptMessageHandlerWithReply,WKNavigationDelegate,WKUIDelegate,WKDownloadDelegate,NSWindowDelegate,UNUserNotificationCenterDelegate {
 var window:NSWindow!;var root:SidebarRoot!;var planner:WKWebView!;var chat:MacChatHost?
 var authentication:NativeAuthentication!;var account:String?;var chrome:NSObject?
 var children:[NSWindow]=[];var downloads:[ObjectIdentifier:URL]=[:]
 var liveRect:NSRect?;var viewport:Double=0
 var started=false
 func applicationDidFinishLaunching(_ notification:Notification){
  if CommandLine.arguments.contains("--self-test"){Task{await runSelfTest()};return}
  account=stateDefaults.string(forKey:"feedback-account")
  window=NSWindow(contentRect:NSRect(x:0,y:0,width:1200,height:850),styleMask:[.titled,.closable,.miniaturizable,.resizable,.fullSizeContentView],backing:.buffered,defer:false)
  window.title="Flow";window.minSize=NSSize(width:740,height:500);window.titleVisibility = .hidden;window.titlebarAppearsTransparent=true;window.isReleasedWhenClosed=false;window.delegate=self;window.setFrameAutosaveName("FlowNativeMain")
  root=SidebarRoot(frame:window.contentLayoutRect);window.contentView=root
  let c=WKWebViewConfiguration();c.websiteDataStore = .default();c.mediaTypesRequiringUserActionForPlayback=[]
  c.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"plannerNative")
  c.userContentController.addUserScript(WKUserScript(source:Self.plannerScript,injectionTime:.atDocumentStart,forMainFrameOnly:true))
  planner=WKWebView(frame:root.bounds,configuration:c);planner.autoresizingMask=[.width,.height];planner.navigationDelegate=self;planner.uiDelegate=self;planner.allowsBackForwardNavigationGestures=true;root.addSubview(planner)
  authentication=NativeAuthentication(webView:planner)
  UNUserNotificationCenter.current().delegate=self
  if stateDefaults.data(forKey:"native-mac-schedule")==nil {
   let previous=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("com.arinpace.flow.mac/widget-schedule.json")
   if let data=try? Data(contentsOf:previous),let _=try? WidgetSchedule.decode(data){stateDefaults.set(data,forKey:"native-mac-schedule")}
  }
  Task{await MacTaskNotifications.shared.refresh()}
  installMenu();window.center();NSApp.unhide(nil);window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
  if let cls=NSClassFromString("FlowWindowChrome") as? NSObject.Type {chrome=cls.init();chrome?.perform(NSSelectorFromString("configureWithTitle:centerY:"),with:"Flow",with:NSNumber(value:44))}
  planner.load(URLRequest(url:origin));startNativeDiagnostics()
 }
 func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{window?.deminiaturize(nil);window?.makeKeyAndOrderFront(nil);return true}
 func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{true}
 func applicationDidBecomeActive(_ notification:Notification){planner?.evaluateJavaScript("window.dispatchEvent(new Event('focus'))",completionHandler:nil)}
 func applicationWillTerminate(_ notification:Notification){UserDefaults.standard.synchronize();stateDefaults.synchronize()}
 func windowDidResize(_ notification:Notification){layoutChat()}
 func installMenu(){
  let menu=NSMenu();let app=NSMenuItem();menu.addItem(app);let appMenu=NSMenu();app.submenu=appMenu
  appMenu.addItem(withTitle:"About Flow",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"");appMenu.addItem(.separator());appMenu.addItem(withTitle:"Hide Flow",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h");appMenu.addItem(withTitle:"Quit Flow",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
  let edit=NSMenuItem(title:"Edit",action:nil,keyEquivalent:"");let edits=NSMenu(title:"Edit");edit.submenu=edits;menu.addItem(edit)
  for (name,action,key) in [("Undo","undo:","z"),("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {edits.addItem(withTitle:name,action:NSSelectorFromString(action),keyEquivalent:key)}
  let view=NSMenuItem(title:"View",action:nil,keyEquivalent:"");let views=NSMenu(title:"View");view.submenu=views;menu.addItem(view);let reload=views.addItem(withTitle:"Reload current view",action:#selector(reloadCurrent),keyEquivalent:"r");reload.target=self
  let win=NSMenuItem(title:"Window",action:nil,keyEquivalent:"");win.submenu=NSMenu(title:"Window");menu.addItem(win);NSApp.windowsMenu=win.submenu;win.submenu?.addItem(withTitle:"Minimize",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m");NSApp.mainMenu=menu
 }
 @objc func reloadCurrent(){if let chat,!chat.container.isHidden{chat.currentBrowser.reload()}else{planner.reload()}}
 static let plannerScript=#"""
 window.plannerNativeDesktop=true;window.plannerNativeLiveChat=true;window.plannerNativeScreenTime=false;window.plannerNativeChatGPTPortal=true;window.plannerNativeChatGPTRelayVersion=10;window.plannerNativeCodexCloudRelay=false;window.plannerNativeGmailAccounts=true;
 document.addEventListener('DOMContentLoaded',()=>{
  document.documentElement.dataset.macApp='true';document.documentElement.dataset.macUnifiedToolbar='true';document.documentElement.dataset.edgeToEdge='true';
  let previous='';const theme=()=>{const dark=document.documentElement.dataset.theme==='dark';if(String(dark)!==previous){previous=String(dark);window.webkit.messageHandlers.plannerNative.postMessage({action:'plannerTheme',dark}).catch(()=>{})}};theme();new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 });
 document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(e.defaultPrevented||!a||a.hasAttribute('download')||!/^https?:/i.test(a.href)||a.origin===location.origin||localStorage.getItem('planner-open-links-in-browser')!=='true')return;e.preventDefault();window.webkit.messageHandlers.plannerNative.postMessage({action:'openExternalLink',url:a.href}).catch(()=>{})});
 """#
 func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
  guard message.frameInfo.isMainFrame,let u=message.frameInfo.request.url,AppConfiguration.isPlanner(u),let b=message.body as? [String:Any],let action=b["action"] as? String else{replyHandler(nil,"Untrusted native bridge request.");return}
  Task{@MainActor in do{replyHandler(try await handle(action,b),nil)}catch is NativeAuthenticationCancelled{replyHandler(["cancelled":true],nil)}catch{replyHandler(nil,(error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription)}}
 }
 func portal(_ b:[String:Any])throws->MacChatHost{
  guard let who=b["account"] as? String,!who.isEmpty,who==account else{throw NativeError("Sign into the same Flow account first.")}
  if chat?.account != who {chat?.container.removeFromSuperview();chat=MacChatHost(account:who,owner:self)}
  return chat!
 }
 func layoutChat(){guard let rect=liveRect,let chat else{return};let scale=viewport>0 ? planner.bounds.width/viewport:1
  let frame=NSRect(x:rect.minX*scale,y:rect.minY*scale,width:rect.width*scale,height:rect.height*scale).intersection(root.bounds)
  chat.container.frame=frame;chat.layout()
 }
 func show(_ portal:MacChatHost,body:[String:Any])throws{
  if let r=body["rect"] as? [String:Double],let x=r["x"],let y=r["y"],let w=r["width"],let h=r["height"],let vw=body["viewportWidth"] as? Double,[x,y,w,h,vw].allSatisfy({$0.isFinite}),w>0,h>0,vw>0 {liveRect=NSRect(x:x,y:y,width:w,height:h);viewport=vw}
  else if liveRect==nil {liveRect=NSRect(x:max(0,planner.bounds.width-440),y:88,width:min(440,planner.bounds.width),height:max(1,planner.bounds.height-88));viewport=planner.bounds.width}
  if portal.container.superview==nil {root.addSubview(portal.container)};portal.container.isHidden=false;layoutChat()
 }
 func hideChat(){liveRect=nil;chat?.container.isHidden=true}
 func handle(_ action:String,_ b:[String:Any])async throws->Any {
  switch action {
  case "plannerTheme":let dark=b["dark"] as? Bool == true;UserDefaults.standard.set(dark,forKey:"planner-dark-mode");window.appearance=NSAppearance(named:dark ? .darkAqua:.aqua);return ["ok":true]
  case "localReplicaAccount":let next=b["account"] as? String;if account != next {hideChat();chat?.container.removeFromSuperview();chat=nil};account=next;stateDefaults.set(next,forKey:"feedback-account");try LocalReplicaStore.activate(next);return ["ok":true]
  case "localReplica":guard let who=b["account"] as? String,who==account,let kind=b["kind"] as? String,let at=b["savedAt"] as? Double,let data=b["data"] else{throw NativeError("Invalid local copy.")};try LocalReplicaStore.save(account:who,kind:kind,savedAt:at,payload:data);return ["ok":true]
  case "googleSignIn":try await authentication.signIn();return ["ok":true]
  case "googleConnection","whoopConnection":guard let raw=b["url"] as? String,let u=URL(string:raw) else{throw NativeError("Missing connection URL.")};if action=="googleConnection"{try await authentication.connectGoogle(u)}else{try await authentication.connectWhoop(u)};return ["ok":true]
  case "configureFlowConnectAgent":
   guard b["account"] as? String==account,let id=b["receiverId"] as? String,UUID(uuidString:id) != nil,let token=b["transferToken"] as? String,token.range(of:#"^fcl_[a-f0-9]{64}$"#,options:.regularExpression) != nil,let expiry=b["expiresAt"] as? String else{throw NativeError("Invalid connection destination.")}
   let folder=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/Flow Connect")
   try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
   let target=folder.appendingPathComponent("agent-target.json"),value:[String:String]=["receiverId":id,"transferToken":token,"expiresAt":expiry,"account":account ?? "","label":b["label"] as? String ?? "Cloud machine","fingerprint":b["fingerprint"] as? String ?? ""]
   try JSONSerialization.data(withJSONObject:value).write(to:target,options:.atomic);try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:target.path)
   NSWorkspace.shared.open(URL(string:"flow-connect://agent")!);return ["configured":true,"receiverId":id]
  case "openFlowConnect":
   let app=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications/Flow Connect.app")
   guard FileManager.default.fileExists(atPath:app.path) else{throw NativeError("Flow Connect is not installed on this Mac.")}
   NSWorkspace.shared.open(app);return ["ok":true]
  case "flowConnectStatus":
   let folder=FileManager.default.homeDirectoryForCurrentUser
   let installed=FileManager.default.fileExists(atPath:folder.appendingPathComponent("Applications/Flow Connect.app").path)
   guard installed,let bytes=try? Data(contentsOf:folder.appendingPathComponent("Library/Application Support/Flow Connect/desktop.json")),let settings=(try? JSONSerialization.jsonObject(with:bytes)) as? [String:String],let token=settings["token"] else{return ["available":false]}
   var request=URLRequest(url:URL(string:"http://localhost:8787/desktop/status")!);request.timeoutInterval=3;request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization")
   guard let (data,response)=try? await URLSession.shared.data(for:request),(response as? HTTPURLResponse)?.statusCode==200,let value=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any] else{return ["available":true,"running":false,"connected":false]}
   return ["available":true,"running":true,"connected":value["connected"] as? Bool == true,"pending":value["pending"] as? Bool == true,"account":value["account"] as? String ?? ""]
  case "openExternalLink":guard let raw=b["url"] as? String,let u=URL(string:raw),["https","http"].contains(u.scheme ?? "") else{throw NativeError("Invalid web address.")};NSWorkspace.shared.open(u);return ["ok":true]
  case "chatGPTLiveChat","chatGPTMCPSettings":
   if b["visible"] as? Bool != true {hideChat();return ["ok":true]}
   let p=try portal(b);try show(p,body:b)
   if action=="chatGPTMCPSettings" {return try await p.openMCP()}
   try p.prepare(b);return ["ok":true]
  case "chatGPTPortal","chatGPTSiteSignIn","chatGPTGmailAccounts":let p=try portal(b);try show(p,body:b);if let raw=b["url"] as? String,let target=conversation(raw){p.pinned=target;p.load(target)}else if p.browser.url==nil{p.load(URL(string:"https://chatgpt.com/")!)};return ["ok":true]
  case "chatGPTRelayStatus":return try await portal(b).status()
  case "chatGPTRelaySend":let p=try portal(b);try show(p,body:b);return try await p.send(b)
  case "chatGPTRelayResume":return try await portal(b).resume(b)
  case "chatGPTRelayStop":let p=try portal(b);_ = try await p.browser.evaluateJavaScript("[...document.querySelectorAll('button')].find(n=>n.dataset.testid==='stop-button'||/^(Stop|Stop generating|Stop streaming|Stop task)$/i.test(n.getAttribute('aria-label')||''))?.click()");p.pending=false;return ["ok":true]
  case "chatGPTRelayDraft":return try await portal(b).browser.evaluateJavaScript("({text:window.__plannerComposerText?.(window.__plannerComposer?.())||'',manual:window.__plannerHumanDraft===true})") ?? [:]
  case "chatGPTRelayClearDraft":let p=try portal(b);guard let expected=b["expected"] as? String else{throw NativeError("Read the draft first.")};return try await p.browser.callAsyncJavaScript("const box=window.__plannerComposer();if(!box||window.__plannerComposerText(box)!==expected)throw Error('Draft changed.');box.focus();if(box.tagName==='TEXTAREA'){box.select()}else{document.getSelection().selectAllChildren(box)}document.execCommand('delete');box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'deleteContentBackward'}));return {ok:!window.__plannerComposerText(box)}",arguments:["expected":expected],in:nil,contentWorld:.page) ?? [:]
  case "chatGPTRelayMirror":return try await portal(b).mirror(b)
  case "chatGPTRelayModel":let p=try portal(b);return try await p.browser.callAsyncJavaScript(ProviderScripts.script("modelMenuScript"),arguments:["operation":b["operation"] ?? "open","id":b["id"] ?? NSNull(),"value":b["value"] ?? NSNull()],in:nil,contentWorld:.page) ?? [:]
  case "previewFile","downloadText":return try await saveFile(b,preview:action=="previewFile")
  case "widgetSchedule":guard b["account"] as? String==account else{throw NativeError("Account changed.")};if let schedule=b["schedule"] {stateDefaults.set(try JSONSerialization.data(withJSONObject:schedule),forKey:"native-mac-schedule")};await MacTaskNotifications.shared.refresh();return ["ok":true]
  case "clearWidgetSchedule":stateDefaults.removeObject(forKey:"native-mac-schedule");await MacTaskNotifications.shared.refresh();return ["ok":true]
  case "taskNotificationPermission":return try await MacTaskNotifications.shared.requestPermission()
  case "taskNotificationStatus":return await MacTaskNotifications.shared.status()
  case "taskNotificationSettings":guard b["account"] as? String==account,let options=b["settings"] else{throw NativeError("Account changed.")};try await MacTaskNotifications.shared.configure(options);return ["ok":true]
  case "taskFeedback":return NSNull()
  case "taskFeedbackDelivery":return NSNull()
  case "widgetDeliverySession","taskFeedbackApplied","ackTaskFeedback","reloadWidgets":return ["ok":true]
  case "widgetStatus":return ["available":false,"generatedAt":0,"validUntil":0,"eventCount":0,"currentTask":""]
  default:throw NativeError("This action is unavailable in the native Mac host: "+action)
  }
 }
 func saveFile(_ b:[String:Any],preview:Bool)async throws->Any{
  let name=URL(fileURLWithPath:b["name"] as? String ?? "Flow download").lastPathComponent;let data:Data
  if let text=b["text"] as? String {data=Data(text.utf8)}else if let raw=b["data"] as? String,let comma=raw.firstIndex(of:","),let decoded=Data(base64Encoded:String(raw[raw.index(after:comma)...])) {data=decoded}else{throw NativeError("Missing file.")}
  guard data.count<=30*1024*1024 else{throw NativeError("File exceeds the size limit.")}
  if preview {let folder=FileManager.default.temporaryDirectory.appendingPathComponent("Flow-"+UUID().uuidString);try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true);let u=folder.appendingPathComponent(name);try data.write(to:u,options:.atomic);NSWorkspace.shared.open(u);return ["destination":"opened"]}
  let panel=NSSavePanel();panel.nameFieldStringValue=name;guard await panel.beginSheetModal(for:window) == .OK,let u=panel.url else{return ["cancelled":true]};try data.write(to:u,options:.atomic);return ["ok":true]
 }
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  if webView===planner,let at=CommandLine.arguments.firstIndex(of:"--flow-connect-target"),CommandLine.arguments.count>at+1,UUID(uuidString:CommandLine.arguments[at+1]) != nil {
   let id=CommandLine.arguments[at+1]
   Task{@MainActor in for _ in 0..<80 {if (try? await self.planner.evaluateJavaScript("typeof window.flowConnectPair==='function'")) as? Bool==true{_ = try? await self.planner.callAsyncJavaScript("return await window.flowConnectPair(receiverId)",arguments:["receiverId":id],in:nil,contentWorld:.page);break};try? await Task.sleep(for:.milliseconds(250))}}
  }
if webView===planner{started=true}}
 func webViewWebContentProcessDidTerminate(_ webView:WKWebView){webView.reload()}
 func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
  guard let u=navigationAction.request.url else{decisionHandler(.cancel);return}
  if AppConfiguration.isPlanner(u)||["about","blob","data"].contains(u.scheme ?? ""){decisionHandler(navigationAction.shouldPerformDownload ? .download:.allow);return}
  if navigationAction.targetFrame?.isMainFrame==true {decisionHandler(.cancel);if ["https","http"].contains(u.scheme ?? ""){openInternal(u)}else if ["mailto","tel"].contains(u.scheme ?? ""){NSWorkspace.shared.open(u)};return};decisionHandler(.allow)
 }
 func openInternal(_ u:URL){let config=WKWebViewConfiguration();config.websiteDataStore=planner.configuration.websiteDataStore;let w=NSWindow(contentRect:NSRect(x:0,y:0,width:800,height:700),styleMask:[.titled,.closable,.resizable],backing:.buffered,defer:false);w.isReleasedWhenClosed=false;let browser=WKWebView(frame:NSRect(x:0,y:0,width:800,height:700),configuration:config);browser.uiDelegate=self;browser.navigationDelegate=nil;w.title=u.host ?? "Website";w.contentView=browser;children.append(w);browser.load(URLRequest(url:u));w.center();w.makeKeyAndOrderFront(nil)}
 func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView?{guard let u=navigationAction.request.url else{return nil};openInternal(u);return nil}
 func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){let p=NSOpenPanel();p.canChooseDirectories=parameters.allowsDirectories;p.allowsMultipleSelection=parameters.allowsMultipleSelection;p.beginSheetModal(for:window){completionHandler($0 == .OK ? p.urls:nil)}}
 func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping()->Void){let a=NSAlert();a.messageText=message;a.beginSheetModal(for:window){_ in completionHandler()}}
 func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){let a=NSAlert();a.messageText=message;a.addButton(withTitle:"OK");a.addButton(withTitle:"Cancel");a.beginSheetModal(for:window){completionHandler($0 == .alertFirstButtonReturn)}}
 func webView(_ webView:WKWebView,decidePolicyFor navigationResponse:WKNavigationResponse,decisionHandler:@escaping(WKNavigationResponsePolicy)->Void){let attachment=(navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField:"Content-Disposition")?.lowercased().contains("attachment")==true;decisionHandler(!navigationResponse.canShowMIMEType||attachment ? .download:.allow)}
 func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate=self}
 func webView(_ webView:WKWebView,navigationResponse:WKNavigationResponse,didBecome download:WKDownload){download.delegate=self}
 func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void){let p=NSSavePanel();p.nameFieldStringValue=URL(fileURLWithPath:suggestedFilename).lastPathComponent;p.beginSheetModal(for:window){completionHandler($0 == .OK ? p.url:nil)}}
 func download(_ download:WKDownload,didFailWithError error:Error,resumeData:Data?){let a=NSAlert();a.messageText="Download failed";a.informativeText=error.localizedDescription;a.beginSheetModal(for:window)}
 nonisolated func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,withCompletionHandler completionHandler:@escaping(UNNotificationPresentationOptions)->Void){completionHandler([.banner,.list,.sound])}
}

@MainActor final class MacChatHost:NSObject,WKNavigationDelegate,WKUIDelegate,WKScriptMessageHandlerWithReply {
 let account:String;weak var owner:FlowMac?;let container=SidebarRoot();let browser:WKWebView
 var pinned:URL?;var loadedChat:String?;var setup=false;var pending=false;var submitted=false;var baseline=0;var setupStage=""
 private var urlObservation:NSKeyValueObservation?
 var popups:[WKWebView]=[];var popupBars:[NSView]=[];var loadError:String?
 var currentBrowser:WKWebView{popups.last ?? browser}
 init(account:String,owner:FlowMac,store:WKWebsiteDataStore?=nil,start:URL?=URL(string:"https://chatgpt.com/")){
  self.account=account;self.owner=owner
  let c=WKWebViewConfiguration();let key="chatgpt-web-store:"+account
  let identifier=UUID(uuidString:UserDefaults.standard.string(forKey:key) ?? "") ?? UUID();if store==nil{UserDefaults.standard.set(identifier.uuidString,forKey:key)}
  c.websiteDataStore=store ?? WKWebsiteDataStore(forIdentifier:identifier);c.mediaTypesRequiringUserActionForPlayback=[]
  for name in ["composerReader","deletionObserver"]{c.userContentController.addUserScript(WKUserScript(source:ProviderScripts.script(name),injectionTime:.atDocumentStart,forMainFrameOnly:true))}
  browser=WKWebView(frame:NSRect(x:0,y:0,width:440,height:700),configuration:c);super.init()
  c.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"plannerLiveChat")
  browser.navigationDelegate=self;browser.uiDelegate=self;browser.allowsBackForwardNavigationGestures=true
  container.addSubview(browser);container.isHidden=true
  urlObservation=browser.observe(\.url,options:[.new]){[weak self] _,_ in Task{@MainActor [weak self] in guard let self,!self.setup,!self.pending,let target=self.pinned,let current=conversation(self.browser.url?.absoluteString),current != target else{return};self.load(target)}}
  if let start{load(start)}
 }
 func layout(){browser.frame=container.bounds;for (i,p) in popups.enumerated(){popupBars[i].frame=NSRect(x:0,y:0,width:container.bounds.width,height:44);p.frame=NSRect(x:0,y:44,width:container.bounds.width,height:max(1,container.bounds.height-44))}}
 func load(_ u:URL){loadError=nil;if browser.url != u||browser.url==nil{browser.load(URLRequest(url:u,timeoutInterval:30))}}
 func prepare(_ b:[String:Any])throws{
  guard let id=b["chatId"] as? String,UUID(uuidString:id) != nil,let target=conversation(b["url"] as? String) else{throw NativeError("Choose a linked ChatGPT conversation.")}
  let changed=loadedChat != id || pinned != target || setup;loadedChat=id;pinned=target
  if setup{setup=false;setupStage="";closeAllPopups()};if changed{load(target)}
 }
 func waitForPage(_ target:URL)async throws{
  for _ in 0..<240 {if let error=loadError{throw NativeError(error)};if !browser.isLoading,browser.url?.host==target.host,browser.url?.path==target.path {let ready=try? await browser.evaluateJavaScript("document.readyState!=='loading' && !!document.body");if ready as? Bool==true{return}};try await Task.sleep(for:.milliseconds(100))};throw NativeError("ChatGPT is still loading. Use View → Reload current view to retry.")
 }
 func status()async throws->[String:Any]{
  guard browser.url?.host=="chatgpt.com",!browser.isLoading else{return ["ready":false,"needsLogin":false,"phase":pending ? "running":"idle"]}
  let script=#"""
  (()=>{const box=window.__plannerComposer?.(),visible=n=>n.getClientRects().length,buttons=[...document.querySelectorAll('button')].filter(visible),label=n=>(n.getAttribute('aria-label')||n.innerText||'').trim(),guest=buttons.some(n=>/^(Log in|Sign in)$/i.test(label(n))),running=buttons.some(n=>n.dataset.testid==='stop-button'||/^(Stop|Stop generating|Stop streaming|Stop task)$/i.test(label(n))),messages=[...document.querySelectorAll('[data-message-author-role="assistant"],[data-markdown-text-style="assistant-message"]')];return {ready:!!box && !guest,needsLogin:guest,guest,running,interaction:false,text:messages.at(-1)?.innerText||'',count:messages.length}})()
  """#
  var s=try await browser.evaluateJavaScript(script) as? [String:Any] ?? [:]
  let running=s["running"] as? Bool == true
  if let u=conversation(browser.url?.absoluteString){s["url"]=u.absoluteString}
  if pending&&submitted && !running,conversation(browser.url?.absoluteString) != nil,(s["count"] as? Int ?? 0)>baseline {pending=false}
  s["phase"]=pending ? "running":submitted ? "completed":"idle";return s
 }
 func send(_ b:[String:Any])async throws->[String:Any]{
  guard !pending,let text=b["text"] as? String,!text.isEmpty,text.count<=100000,let id=b["chatId"] as? String,UUID(uuidString:id) != nil else{throw NativeError("Choose an idle chat and enter a message.")}
  guard (b["files"] as? [Any] ?? []).isEmpty else{throw NativeError("Attach files directly in the ChatGPT sidebar.")}
  let key="chatgpt-relay-request:"+account+":"+id
  let turn=b["turnId"] as? String ?? UUID().uuidString
  if let saved=UserDefaults.standard.dictionary(forKey:key),saved["turnId"] as? String==turn {return try await resume(b)}
  let target=conversation(b["url"] as? String) ?? URL(string:"https://chatgpt.com/")!
  let isNew=conversation(b["url"] as? String)==nil
  if browser.url != nil,browser.url != target {let draft=try? await browser.evaluateJavaScript("window.__plannerComposerText?.(window.__plannerComposer?.())||''");guard (draft as? String ?? "").isEmpty else{throw NativeError("Review the current ChatGPT draft before switching chats.")}}
  pinned=nil;loadedChat=id;setup=false;load(target);try await waitForPage(target)
  if isNew {_ = try await browser.callAsyncJavaScript(ProviderScripts.script("regularChatScript"),arguments:[:],in:nil,contentWorld:.page)}
  baseline=(try? await status()["count"] as? Int) ?? 0
  UserDefaults.standard.set(["turnId":turn,"confirmed":false,"direct":true,"baseline":baseline],forKey:key)
  let script=#"""
  const pause=ms=>new Promise(r=>setTimeout(r,ms));let box;
  for(let i=0;i<120;i++){box=window.__plannerComposer?.();if(box)break;await pause(100)}
  if(!box)throw Error('Sign into ChatGPT first.');if(window.__plannerComposerText(box).trim())throw Error('ChatGPT has an unsent draft. Review it before sending.');
  window.__plannerRelayEditing=true;box.focus();try{if(box.tagName==='TEXTAREA'){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(box,text)}else{document.execCommand('insertText',false,text)}box.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}))}finally{window.__plannerRelayEditing=false}
  await pause(300);if(window.__plannerComposerText(box).trim()!==text.trim())throw Error('Draft insertion was not confirmed. No message was sent.');
  let send;for(let i=0;i<100;i++){send=box.closest('form')?.querySelector('button[type=submit]:not(:disabled)')||[...document.querySelectorAll('button')].find(n=>!n.disabled&&n.getClientRects().length&&(['send-button','composer-submit-button'].includes(n.dataset.testid)||/^(Send|Send prompt|Send message|Submit)$/i.test(n.getAttribute('aria-label')||'')));if(send)break;await pause(100)}
  if(!send)throw Error('ChatGPT Send is unavailable. Your draft is retained.');send.click();await pause(500);const running=[...document.querySelectorAll('button')].some(n=>n.dataset.testid==='stop-button');if(window.__plannerComposerText(box).trim()===text.trim()&&!running)throw Error('Submission is not confirmed. Review the existing draft before retrying.');return true;
  """#
  _ = try await browser.callAsyncJavaScript(script,arguments:["text":text],in:nil,contentWorld:.page);pending=true;submitted=true
  UserDefaults.standard.set(["turnId":turn,"confirmed":true,"direct":true,"baseline":baseline],forKey:key)
  for _ in 0..<100{if let u=conversation(browser.url?.absoluteString){pinned=u;UserDefaults.standard.set(["turnId":turn,"confirmed":true,"direct":true,"baseline":baseline,"url":u.absoluteString],forKey:key);return ["ok":true,"url":u.absoluteString,"phase":"running"]};try await Task.sleep(for:.milliseconds(100))}
  return ["ok":true,"phase":"running"]
 }
 func resume(_ b:[String:Any])async throws->[String:Any]{
  guard let id=b["chatId"] as? String,let turn=b["turnId"] as? String,let saved=UserDefaults.standard.dictionary(forKey:"chatgpt-relay-request:"+account+":"+id),saved["turnId"] as? String==turn else{throw NativeError("No matching request receipt exists. Open the existing chat to review it.")}
  guard saved["confirmed"] as? Bool==true else{throw NativeError("Submission was interrupted. Review the existing chat and draft before retrying; nothing was sent again.")}
  guard let target=conversation(b["url"] as? String) ?? conversation(saved["url"] as? String) ?? conversation(browser.url?.absoluteString) else{throw NativeError("The submitted conversation URL is not available yet. Open the session; no replacement was created.")}
  pending=true;submitted=true;baseline=saved["baseline"] as? Int ?? 0;pinned=target;loadedChat=id;load(target);try await waitForPage(target);return try await status()
 }
 func openMCP()async throws->[String:Any]{
  if setup{return ["stage":setupStage]};setup=true;let u=URL(string:"https://chatgpt.com/settings/plugins-settings")!;load(u);try await waitForPage(u)
  let result=try await browser.evaluateJavaScript(ProviderScripts.script("mcpSetupScript")) as? [String:Any] ?? [:];setupStage=result["stage"] as? String ?? "";return result
 }
 func mirror(_ b:[String:Any])async throws->[String:Any]{
  guard !pending,let target=conversation(b["url"] as? String) else{throw NativeError("Choose an idle linked chat.")}
  let draft=try? await browser.evaluateJavaScript("window.__plannerComposerText?.(window.__plannerComposer?.())||''");guard (draft as? String ?? "").isEmpty else{throw NativeError("Review your unsent ChatGPT draft before syncing.")}
  let previous=pinned;pinned=nil;defer{pinned=previous};load(target);try await waitForPage(target)
  let patch=b["patch"] as? [String:Any] ?? [:]
  func op(_ name:String,title:String="",before:[String:Any]?=nil)async throws->[String:Any]{try await browser.callAsyncJavaScript(ProviderScripts.script("mirrorScript"),arguments:["operation":name,"url":target.absoluteString,"title":title,"expected":before as Any? ?? NSNull()],in:nil,contentWorld:.page) as? [String:Any] ?? [:]}
  var state=try await op("read")
  if let title=patch["title"] as? String,title != state["title"] as? String{state=try await op("rename",title:title,before:b["expected"] as? [String:Any] ?? state)}
  if patch["deleted"] as? Bool==true {return try await op("delete",before:state)}
  if let archive=patch["archived"] as? Bool,archive != state["archived"] as? Bool{state=try await op(archive ? "archive":"unarchive",before:state)}
  return state
 }
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
  loadError=nil
  if webView===browser,webView.url?.host=="chatgpt.com"{webView.evaluateJavaScript(ProviderScripts.script("liveChatScript"),completionHandler:nil)}
 }
 func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){if (error as NSError).code != NSURLErrorCancelled {loadError=error.localizedDescription}}
 func webViewWebContentProcessDidTerminate(_ webView:WKWebView){webView.reload()}
 func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
  if webView===browser,!setup,!pending,let pinned,navigationAction.targetFrame?.isMainFrame==true,let requested=conversation(navigationAction.request.url?.absoluteString),requested != pinned{decisionHandler(.cancel);load(pinned);return}
  if let scheme=navigationAction.request.url?.scheme,["mailto","tel"].contains(scheme),let u=navigationAction.request.url{NSWorkspace.shared.open(u);decisionHandler(.cancel);return}
  decisionHandler(navigationAction.shouldPerformDownload ? .download:.allow)
 }
 func webView(_ webView:WKWebView,decidePolicyFor navigationResponse:WKNavigationResponse,decisionHandler:@escaping(WKNavigationResponsePolicy)->Void){owner?.webView(webView,decidePolicyFor:navigationResponse,decisionHandler:decisionHandler)}
 func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate=owner}
 func webView(_ webView:WKWebView,navigationResponse:WKNavigationResponse,didBecome download:WKDownload){download.delegate=owner}
 func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping([URL]?)->Void){owner?.webView(webView,runOpenPanelWith:parameters,initiatedByFrame:frame,completionHandler:completionHandler)}
 func webView(_ webView:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping()->Void){owner?.webView(webView,runJavaScriptAlertPanelWithMessage:message,initiatedByFrame:frame,completionHandler:completionHandler)}
 func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){owner?.webView(webView,runJavaScriptConfirmPanelWithMessage:message,initiatedByFrame:frame,completionHandler:completionHandler)}
 func webView(_ webView:WKWebView,requestMediaCapturePermissionFor origin:WKSecurityOrigin,initiatedByFrame frame:WKFrameInfo,type:WKMediaCaptureType,decisionHandler:@escaping(WKPermissionDecision)->Void){decisionHandler(.prompt)}
 func webView(_ webView:WKWebView,createWebViewWith configuration:WKWebViewConfiguration,for navigationAction:WKNavigationAction,windowFeatures:WKWindowFeatures)->WKWebView?{
  guard navigationAction.targetFrame==nil else{return nil}
  let popup=WKWebView(frame:.zero,configuration:configuration);popup.navigationDelegate=self;popup.uiDelegate=self
  let bar=SidebarRoot();bar.wantsLayer=true;bar.layer?.backgroundColor=NSColor.windowBackgroundColor.cgColor
  let back=NSButton(title:"Back to chat",target:self,action:#selector(closePopup));back.frame=NSRect(x:8,y:7,width:120,height:30);bar.addSubview(back)
  let reload=NSButton(title:"Reload",target:self,action:#selector(reloadPopup));reload.frame=NSRect(x:container.bounds.width-90,y:7,width:82,height:30);reload.autoresizingMask=[.minXMargin];bar.addSubview(reload)
  popups.append(popup);popupBars.append(bar);container.addSubview(popup);container.addSubview(bar);layout();return popup
 }
 @objc func closePopup(){guard let p=popups.popLast(),let b=popupBars.popLast() else{return};p.stopLoading();p.removeFromSuperview();b.removeFromSuperview()}
 @objc func reloadPopup(){currentBrowser.reload()}
 func closeAllPopups(){while !popups.isEmpty{closePopup()}}
 func webViewDidClose(_ webView:WKWebView){if webView===popups.last{closePopup()}}
 func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void){
  guard message.frameInfo.isMainFrame,message.frameInfo.securityOrigin.host=="chatgpt.com",let body=message.body as? [String:Any],body["action"] as? String=="connect",let owner else{replyHandler(false,nil);return}
  owner.hideChat();owner.planner.evaluateJavaScript("window.dispatchEvent(new CustomEvent('planner-live-chat-connect',{detail:"+json(["account":account,"chatId":loadedChat ?? ""])+"}))",completionHandler:nil);replyHandler(true,nil)
 }
}

@MainActor final class MacTaskNotifications {
 static let shared=MacTaskNotifications();let center=UNUserNotificationCenter.current()
 func configure(_ value:Any)async throws{let options=try JSONDecoder().decode(TaskNotificationOptions.self,from:JSONSerialization.data(withJSONObject:value));guard options.valid,let who=stateDefaults.string(forKey:"feedback-account") else{throw NativeError("Invalid notification settings.")};stateDefaults.set(try JSONEncoder().encode(options),forKey:"task-notifications:"+who);await refresh()}
 func requestPermission()async throws->[String:Any]{_ = try await center.requestAuthorization(options:[.alert,.sound,.badge]);await refresh();return await status()}
 func status()async->[String:Any]{let permission=await center.notificationSettings();let count=await center.pendingNotificationRequests().filter{$0.identifier.hasPrefix("planner.task.")}.count;return ["authorization":permission.authorizationStatus == .authorized ? "authorized":permission.authorizationStatus == .denied ? "denied":"notDetermined","scheduledCount":count,"error":stateDefaults.string(forKey:"task-notification-error") ?? ""]}
 func refresh()async{
  let owned=await center.pendingNotificationRequests().filter{$0.identifier.hasPrefix("planner.task.")};center.removePendingNotificationRequests(withIdentifiers:owned.map(\.identifier))
  guard let who=stateDefaults.string(forKey:"feedback-account"),let data=stateDefaults.data(forKey:"task-notifications:"+who),let options=try? JSONDecoder().decode(TaskNotificationOptions.self,from:data),let raw=stateDefaults.data(forKey:"native-mac-schedule"),let schedule=try? WidgetSchedule.decode(raw) else{return}
  for item in TaskNotificationPlan.make(schedule:schedule,options:options,now:Date().timeIntervalSince1970).prefix(60){let content=UNMutableNotificationContent();content.title=item.title;content.body=item.body;content.sound = .default;content.userInfo=["plannerAccount":who];let delay=max(1,item.at-Date().timeIntervalSince1970);do{try await center.add(UNNotificationRequest(identifier:"planner.task."+item.id,content:content,trigger:UNTimeIntervalNotificationTrigger(timeInterval:delay,repeats:false)))}catch{stateDefaults.set(error.localizedDescription,forKey:"task-notification-error")}}
 }
}

@main struct FlowMacMain {
 @MainActor static func main(){let app=NSApplication.shared;let delegate=FlowMac();app.delegate=delegate;app.setActivationPolicy(.regular);withExtendedLifetime(delegate){app.run()}}
}
