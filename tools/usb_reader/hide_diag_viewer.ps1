# STEREON: parks the MATLAB/Simulink "Diagnostic Viewer" off-screen so it never covers the dashboard.
# The window stays "open" (so MATLAB never re-pops it), just far outside the visible screen.
# Started automatically by STEREON_DASHBOARD_SYNC.m; stops by itself when MATLAB closes.
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class StereonWin2 {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  public static void Park(string prefix) {
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      StringBuilder sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      if (!sb.ToString().StartsWith(prefix)) return true;
      if (!IsWindowVisible(h) || IsIconic(h)) ShowWindow(h, 4);          // SW_SHOWNOACTIVATE (undo old hide/minimise)
      RECT r; GetWindowRect(h, out r);
      if (r.L > -20000) SetWindowPos(h, new IntPtr(1), -30000, -30000, 0, 0, 0x0001 | 0x0010); // off-screen, bottom of Z order, no activate
      return true; }, IntPtr.Zero);
  }
}
"@
# stop any older copy of this helper
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like '*hide_diag_viewer*' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
while (Get-Process -Name MATLAB -ErrorAction SilentlyContinue) {
  try { [StereonWin2]::Park("Diagnostic Viewer") } catch {}
  Start-Sleep -Milliseconds 50
}
