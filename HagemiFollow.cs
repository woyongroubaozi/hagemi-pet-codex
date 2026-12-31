using System;
using System.IO;
using System.Management;
using System.Diagnostics;
using System.Threading;
using System.Text.RegularExpressions;

// Track the GUI process lifetime, not a window handle or one of its CLI children.
internal class HagemiFollow {
  static readonly int session = Process.GetCurrentProcess().SessionId;
  static readonly string root = AppDomain.CurrentDomain.BaseDirectory;
  static readonly string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"HagemiCodex","data");
  static readonly string record = Path.Combine(data,"follow-"+session+".txt");
  const string stopName = @"Local\HagemiCodexFollowStop_1";
  internal static bool IsDesktop(string path,string command) {
    return !String.IsNullOrEmpty(command) &&
      Regex.IsMatch(path??"", @"\\WindowsApps\\OpenAI\.Codex_[^\\]+__2p2nqsd0c76g0\\app\\(ChatGPT|Codex)\.exe$", RegexOptions.IgnoreCase)
      && !Regex.IsMatch(command,@"(?:^|\s)""?--type(?:=|\s)",RegexOptions.IgnoreCase);
  }
  static Process FindDesktop() {
    // When the client isn't running, avoid WMI entirely.
    foreach(string name in new[]{"ChatGPT","Codex"}) {
      var candidates=Process.GetProcessesByName(name);
      bool possible=false;
      foreach(var p in candidates) using(p) {
        try {
          if(p.SessionId==session && !p.MainModule.FileName.EndsWith(@"\resources\codex.exe",StringComparison.OrdinalIgnoreCase)) possible=true;
        } catch { possible=true; }
      }
      if(!possible) continue;
      using(var query=new ManagementObjectSearcher("SELECT ProcessId, ExecutablePath, CommandLine FROM Win32_Process WHERE SessionId="+session+" AND Name='"+name+".exe'"))
      using(var results=query.Get()) {
        foreach(ManagementObject row in results) using(row) {
          if(!IsDesktop(row["ExecutablePath"] as string,row["CommandLine"] as string))continue;
          try {
            var p=Process.GetProcessById(Convert.ToInt32(row["ProcessId"]));
            if(!p.HasExited && p.SessionId==session && String.Equals(p.MainModule.FileName,row["ExecutablePath"] as string,StringComparison.OrdinalIgnoreCase))return p;
            p.Dispose();
          } catch(ArgumentException){} catch(InvalidOperationException){}
        }
      }
    }
    return null;
  }
  static bool PetRunning(){
    Mutex pet;
    if(!Mutex.TryOpenExisting(@"Local\HagemiCodexPet_1",out pet))return false;
    pet.Dispose();return true;
  }
  static void ClosePet(){
    EventWaitHandle stop;
    for(int i=0;i<20 && PetRunning();i++){
      if(EventWaitHandle.TryOpenExisting(stopName,out stop)){
        using(stop)stop.Set();
        break;
      }
      Thread.Sleep(100);
    }
    for(int i=0;i<60 && PetRunning();i++) Thread.Sleep(100);
  }
  static void Follow(Process client) {
    string key=client.Id+"-"+client.StartTime.ToUniversalTime().Ticks;
    // Remember this launch even if the pet exits and the watcher itself is restarted.
    if(!File.Exists(record)||File.ReadAllText(record)!=key){
      if(!PetRunning()){
        var info=new ProcessStartInfo(Path.Combine(root,"HagemiCodex.exe"),"--auto");
        info.UseShellExecute=false;info.WorkingDirectory=root;
        using(var pet=Process.Start(info))pet.WaitForExit(600);
      }
      File.WriteAllText(record,key);
    }
    client.WaitForExit();
    ClosePet();
  }
  static void Main(string[] args){
    if(args.Length==1 && args[0]=="--probe"){
      using(var app=FindDesktop()) Environment.ExitCode=app==null?1:app.Id;
      return;
    }
    bool first;
    using(var mutex=new Mutex(true,@"Local\HagemiCodexFollow_1",out first)){
      if(!first)return;
      Directory.CreateDirectory(data);
      while(true){
        try {
          using(var app=FindDesktop()){
            if(app==null) Thread.Sleep(2000);
            else Follow(app);
          }
        } catch(Exception e){
          try{File.WriteAllText(Path.Combine(data,"follow-error.txt"),DateTime.UtcNow.ToString("o")+" "+e.GetType().Name);}catch{}
          Thread.Sleep(5000);
        }
      }
    }
  }
}
