import Foundation
struct NativeError: Error { let message:String; init(_ message:String){self.message=message} }
@main struct Probe {
 static func main() throws {
  guard let id=Bundle.main.bundleIdentifier,id.hasPrefix("com.arinpace.flow.storage-isolation-test.") else { fatalError("Test bundle only") }
  if CommandLine.arguments.contains("cleanup") {
   UserDefaults(suiteName:id+".state")!.removePersistentDomain(forName:id+".state")
   let directory=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent(id)
   if FileManager.default.fileExists(atPath:directory.path) {try FileManager.default.removeItem(at:directory)}
   return
  }
  let expected=id+".state"
  precondition(WidgetScheduleStore.group==expected)
  let defaults=UserDefaults(suiteName:expected)!
  if CommandLine.arguments.contains("write") {
   defaults.set(id,forKey:"feedback-account");defaults.synchronize()
   try LocalReplicaStore.activate(id)
   try LocalReplicaStore.save(account:id,kind:"calendar",savedAt:1,payload:["revision":1,"events":[]])
   try WidgetScheduleStore.save(.empty)
  }
  precondition(defaults.string(forKey:"feedback-account")==id)
  let directory=FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent(id)
  let copy=directory.appendingPathComponent("Planner Local Copy/replica.json")
  let value=try JSONSerialization.jsonObject(with:Data(contentsOf:copy)) as! [String:Any]
  precondition(value["account"] as? String == id)
  precondition(WidgetScheduleStore.file!.path.hasPrefix(directory.path+"/"))
  print("PASS: "+id+" account, local copy and schedule remain isolated")
 }
}
