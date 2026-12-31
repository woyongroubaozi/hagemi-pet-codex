using System;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
class StartTogether {
  [STAThread] static void Main(){
    string root=AppDomain.CurrentDomain.BaseDirectory;
    try{
      Process.Start("explorer.exe",@"shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App");
      Mutex pet;
      if(Mutex.TryOpenExisting(@"Local\HagemiCodexPet_1",out pet))pet.Dispose();
      else Process.Start(Path.Combine(root,"HagemiCodex.exe"),"--auto");
    }catch(Exception e){MessageBox.Show(e.Message,"Hagemi Codex");}
  }
}
