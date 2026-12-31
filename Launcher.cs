using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
class Hagemi {
  static string FindCodex(string root) {
    foreach(var name in new[]{"ChatGPT","codex"})
    foreach(var proc in Process.GetProcessesByName(name)) using(proc) {
      try {
        string path=proc.MainModule.FileName;
        if(path.IndexOf(@"\WindowsApps\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)<0)continue;
        if(path.EndsWith(@"\app\resources\codex.exe",StringComparison.OrdinalIgnoreCase))return path;
        string bin=Path.Combine(Path.GetDirectoryName(path),"resources","codex.exe");
        if(File.Exists(bin))return bin;
      } catch {}
    }
    var file=Path.Combine(root,"codex-path.txt");
    if(File.Exists(file)){
      var path=File.ReadAllText(file).Trim();
      if(File.Exists(path))return path;
    }
    return "codex.exe";
  }
  [STAThread] static void Main(string[] args) {
    var root=AppDomain.CurrentDomain.BaseDirectory;
    bool first;
    using(var mutex=new Mutex(true,@"Local\HagemiCodexPet_1",out first)) {
      if(!first){ if(Array.IndexOf(args,"--auto")<0)MessageBox.Show("哈基米 Codex 已运行，请使用托盘菜单或 Ctrl+Alt+J 显示。","Hagemi Codex");return; }
      try {
        var config=new ProcessStartInfo(Path.Combine(root,"node.exe"),@"sidecars\pet\main.mjs");
        config.WorkingDirectory=root;config.CreateNoWindow=true;config.UseShellExecute=false;
        config.EnvironmentVariables["HAGEMI_CODEX_BIN"]=FindCodex(root);
        config.EnvironmentVariables.Remove("HAGEMI_ELECTRON");
        config.EnvironmentVariables.Remove("HAGEMI_API_KEY");
        config.EnvironmentVariables.Remove("NODE_OPTIONS");
        config.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        config.RedirectStandardInput=true;
        config.RedirectStandardError=true;
        config.EnvironmentVariables["HAGEMI_FOLLOW_PIPE"]="1";
        using(var stop=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\HagemiCodexFollowStop_1"))
        using(var node=Process.Start(config)){
          var errors=node.StandardError.ReadToEndAsync();
          while(!node.HasExited){
            if(!stop.WaitOne(250))continue;
            try {node.StandardInput.WriteLine("desktop-exited");node.StandardInput.Flush();}
            catch(IOException){}
            break;
          }
          node.WaitForExit();
          string err=errors.Result;
          if(node.ExitCode!=0) MessageBox.Show(err.Substring(0,Math.Min(1200,err.Length)),"Hagemi Codex");
        }
      }catch(Exception e){MessageBox.Show(e.Message,"Hagemi Codex");}
    }
  }
}
