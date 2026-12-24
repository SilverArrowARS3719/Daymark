using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace DaymarkApp
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            bool created;
            using (var mutex = new Mutex(true, "DaymarkWidget", out created))
            {
                if (!created)
                {
                    Native.ShowExisting();
                    return;
                }
                Native.SetProcessDPIAware();
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new WidgetForm());
            }
        }
    }

    static class Native
    {
        public const int WM_NCLBUTTONDOWN = 0xA1;
        public const int HTCAPTION = 2;
        public const int WM_HOTKEY = 0x0312;

        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] public static extern bool ReleaseCapture();
        [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hWnd, int msg, int wParam, int lParam);
        [DllImport("user32.dll")] public static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool redraw);
        [DllImport("gdi32.dll")] public static extern IntPtr CreateRoundRectRgn(int left, int top, int right, int bottom, int widthEllipse, int heightEllipse);
        [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint modifiers, uint key);
        [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
        [DllImport("user32.dll")] public static extern IntPtr FindWindow(string className, string windowName);

        public static void ShowExisting()
        {
            IntPtr hwnd = FindWindow(null, "Daymark");
            if (hwnd == IntPtr.Zero) return;
            ShowWindow(hwnd, 9);
            SetForegroundWindow(hwnd);
        }
    }

    sealed class WidgetForm : Form
    {
        readonly WebView2 web = new WebView2();
        readonly NotifyIcon tray = new NotifyIcon();
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        readonly string dataDir;
        FileSystemWatcher watcher;
        string watchPath;
        bool writing;
        bool quitting;
        bool ready;
        bool migratedReload;
        bool resizing;
        Point resizeMouse;
        Size resizeStart;
        System.Windows.Forms.Timer watchTimer;
        System.Windows.Forms.Timer resizeTimer;

        public WidgetForm()
        {
            json.MaxJsonLength = 8 * 1024 * 1024;
            dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Daymark");
            Directory.CreateDirectory(dataDir);
            Text = "Daymark";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = true;
            TopMost = true;
            MinimumSize = new Size(300, 480);
            MaximumSize = new Size(720, 980);
            BackColor = Color.FromArgb(230, 224, 212);
            KeyPreview = true;
            Opacity = 0;
            ApplyBounds(LoadBounds());

            web.Dock = DockStyle.Fill;
            web.DefaultBackgroundColor = Color.FromArgb(230, 224, 212);
            Controls.Add(web);

            tray.Text = "Daymark";
            tray.Visible = true;
            tray.Icon = LoadIcon();
            Icon = tray.Icon;
            var menu = new ContextMenuStrip();
            menu.Items.Add("Show Daymark", null, delegate { ShowWidget(); });
            menu.Items.Add("Quit", null, delegate { Quit(); });
            tray.ContextMenuStrip = menu;
            tray.Click += delegate { if (Visible) Hide(); else ShowWidget(); };

            Load += async delegate { await StartWeb(); };
            Resize += delegate { ApplyShape(); SaveBounds(); };
            Move += delegate { SaveBounds(); };
            FormClosing += OnClosing;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            Native.RegisterHotKey(this.Handle, 1, 0x0002 | 0x0001, (uint)Keys.D);
            ApplyShape();
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_HOTKEY) ShowWidget();
            base.WndProc(ref m);
        }

        async System.Threading.Tasks.Task StartWeb()
        {
            try
            {
                string appDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app");
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(dataDir, "WebView2"));
                await web.EnsureCoreWebView2Async(env);
                web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                web.CoreWebView2.Settings.AreDevToolsEnabled = false;
                web.CoreWebView2.Settings.IsStatusBarEnabled = false;
                web.CoreWebView2.SetVirtualHostNameToFolderMapping("daymark.local", appDir, CoreWebView2HostResourceAccessKind.Allow);
                web.CoreWebView2.WebMessageReceived += OnMessage;
                web.CoreWebView2.NavigationCompleted += OnNavigated;
                await SeedStorage();
                web.CoreWebView2.Navigate("https://daymark.local/index.html");
            }
            catch (Exception error)
            {
                MessageBox.Show("Daymark needs the Microsoft Edge WebView2 Runtime.\n\n" + error.Message, "Daymark");
                quitting = true;
                Application.Exit();
            }
        }

        async System.Threading.Tasks.Task SeedStorage()
        {
            string migrate = Path.Combine(dataDir, "migrate.json");
            if (!File.Exists(migrate)) return;
            try
            {
                string payload = File.ReadAllText(migrate);
                string script = "try{var cur=null;try{cur=JSON.parse(localStorage.getItem('daymark.v1')||'null')}catch(e){} if(!cur||!cur.tasks||!cur.tasks.length)localStorage.setItem('daymark.v1'," + json.Serialize(payload) + ");}catch(e){}";
                await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(script);
            }
            catch (Exception) { }
        }

        async void OnNavigated(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess) return;
            await ApplyMigration();
            ready = true;
            Opacity = 1;
            ApplyShape();
            Activate();
        }

        async System.Threading.Tasks.Task ApplyMigration()
        {
            string migrate = Path.Combine(dataDir, "migrate.json");
            if (!File.Exists(migrate) || web.CoreWebView2 == null) return;
            try
            {
                string countText = await web.CoreWebView2.ExecuteScriptAsync("(function(){try{var cur=JSON.parse(localStorage.getItem('daymark.v1')||'null');return cur&&cur.tasks?cur.tasks.length:0}catch(e){return 0}})()");
                int count;
                if (!int.TryParse((countText ?? "").Trim('"'), out count)) count = 0;
                if (count == 0)
                {
                    string payload = File.ReadAllText(migrate);
                    string script = "localStorage.setItem('daymark.v1'," + json.Serialize(payload) + ");";
                    await web.CoreWebView2.ExecuteScriptAsync(script);
                    if (!migratedReload)
                    {
                        migratedReload = true;
                        web.CoreWebView2.Reload();
                        return;
                    }
                }
                string done = Path.Combine(dataDir, "migrate.done.json");
                if (File.Exists(done)) File.Delete(done);
                File.Move(migrate, done);
            }
            catch (Exception) { }
        }

        void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            Dictionary<string, object> message = null;
            try { message = json.Deserialize<Dictionary<string, object>>(e.TryGetWebMessageAsString()); }
            catch (Exception)
            {
                try { message = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); }
                catch (Exception) { return; }
            }
            if (message == null || !message.ContainsKey("method")) return;
            int id = message.ContainsKey("id") ? Convert.ToInt32(message["id"]) : 0;
            string method = Convert.ToString(message["method"]);
            var args = message.ContainsKey("args") ? message["args"] as ArrayList : null;
            try
            {
                object result = HandleCommand(method, args);
                Reply(id, result, null);
            }
            catch (Exception error)
            {
                Reply(id, null, error.Message);
            }
        }

        object HandleCommand(string method, ArrayList args)
        {
            if (method == "window:minimize") { WindowState = FormWindowState.Minimized; return null; }
            if (method == "window:hide") { Hide(); return null; }
            if (method == "app:quit") { Quit(); return null; }
            if (method == "window:drag")
            {
                Native.ReleaseCapture();
                Native.SendMessage(this.Handle, Native.WM_NCLBUTTONDOWN, Native.HTCAPTION, 0);
                return null;
            }
            if (method == "window:on-top") { TopMost = Flag(args, 0); return null; }
            if (method == "window:spaces") { return null; }
            if (method == "window:opacity")
            {
                double value = Number(args, 0, 1);
                Opacity = Math.Min(1, Math.Max(0.8, value));
                return null;
            }
            if (method == "window:background")
            {
                string color = TextArg(args, 0);
                if (color == "#141311")
                {
                    BackColor = Color.FromArgb(20, 19, 17);
                    web.DefaultBackgroundColor = BackColor;
                }
                else
                {
                    BackColor = Color.FromArgb(230, 224, 212);
                    web.DefaultBackgroundColor = BackColor;
                }
                return null;
            }
            if (method == "window:get-size")
            {
                return new Dictionary<string, object> { { "width", Width }, { "height", Height } };
            }
            if (method == "window:set-size")
            {
                Size next = Clamp((int)Math.Round(Number(args, 0, Width)), (int)Math.Round(Number(args, 1, Height)));
                Size = next;
                ApplyShape();
                return new Dictionary<string, object> { { "width", Width }, { "height", Height } };
            }
            if (method == "window:resize")
            {
                BeginResize();
                return null;
            }
            if (method == "app:login") { SetLogin(Flag(args, 0)); return null; }
            if (method == "tray:text")
            {
                string text = TextArg(args, 0);
                if (text.Length > 63) text = text.Substring(0, 63);
                tray.Text = string.IsNullOrEmpty(text) ? "Daymark" : text;
                return null;
            }
            if (method == "sync:choose") { return Choose(TextArg(args, 0)); }
            if (method == "sync:read") { return ReadSync(TextArg(args, 0)); }
            if (method == "sync:write") { WriteSync(TextArg(args, 0), TextArg(args, 1)); return true; }
            if (method == "sync:watch") { return Watch(TextArg(args, 0)); }
            if (method == "sync:unwatch") { StopWatch(); return true; }
            if (method == "notify")
            {
                var payload = args != null && args.Count > 0 ? args[0] as Dictionary<string, object> : null;
                string title = payload != null && payload.ContainsKey("title") ? Convert.ToString(payload["title"]) : "Daymark";
                string body = payload != null && payload.ContainsKey("body") ? Convert.ToString(payload["body"]) : "";
                tray.ShowBalloonTip(4000, title, body, ToolTipIcon.None);
                return null;
            }
            throw new Exception("Unknown command");
        }

        void Reply(int id, object result, string error)
        {
            if (web.CoreWebView2 == null) return;
            var payload = new Dictionary<string, object> { { "id", id }, { "result", result }, { "error", error } };
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(payload));
        }

        void Emit(string scriptPayload)
        {
            if (web.CoreWebView2 == null) return;
            web.CoreWebView2.PostWebMessageAsJson(scriptPayload);
        }

        static bool Flag(ArrayList args, int index)
        {
            return args != null && args.Count > index && Convert.ToBoolean(args[index]);
        }

        static double Number(ArrayList args, int index, double fallback)
        {
            if (args == null || args.Count <= index || args[index] == null) return fallback;
            return Convert.ToDouble(args[index]);
        }

        static string TextArg(ArrayList args, int index)
        {
            if (args == null || args.Count <= index || args[index] == null) return "";
            return Convert.ToString(args[index]);
        }

        string Choose(string mode)
        {
            if (mode == "open")
            {
                using (var dialog = new OpenFileDialog())
                {
                    dialog.Title = "Open a Daymark file";
                    dialog.Filter = "Daymark|*.json";
                    return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
                }
            }
            using (var dialog = new SaveFileDialog())
            {
                dialog.Title = "Create a Daymark file";
                dialog.Filter = "Daymark|*.json";
                dialog.FileName = "daymark.json";
                dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
            }
        }

        static string SafeJson(string filePath)
        {
            if (string.IsNullOrEmpty(filePath) || filePath.Length > 1024) return null;
            string resolved = Path.GetFullPath(filePath);
            if (!resolved.EndsWith(".json", StringComparison.OrdinalIgnoreCase)) return null;
            return resolved;
        }

        string ReadSync(string filePath)
        {
            string target = SafeJson(filePath);
            if (target == null || !File.Exists(target)) return null;
            return File.ReadAllText(target);
        }

        void WriteSync(string filePath, string contents)
        {
            string target = SafeJson(filePath);
            if (target == null) throw new Exception("Bad sync file");
            writing = true;
            string tmp = target + ".tmp";
            Directory.CreateDirectory(Path.GetDirectoryName(target));
            File.WriteAllText(tmp, contents ?? "");
            if (File.Exists(target)) File.Delete(target);
            File.Move(tmp, target);
            var timer = new System.Windows.Forms.Timer { Interval = 500 };
            timer.Tick += delegate { writing = false; timer.Stop(); timer.Dispose(); };
            timer.Start();
        }

        bool Watch(string filePath)
        {
            StopWatch();
            string target = SafeJson(filePath);
            if (target == null) return false;
            watchPath = target;
            watcher = new FileSystemWatcher(Path.GetDirectoryName(target));
            watcher.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName;
            watcher.Changed += OnWatch;
            watcher.Created += OnWatch;
            watcher.Renamed += OnWatch;
            watcher.EnableRaisingEvents = true;
            return true;
        }

        void OnWatch(object sender, FileSystemEventArgs e)
        {
            if (IsDisposed) return;
            BeginInvoke(new Action(QueueWatchRead));
        }

        void QueueWatchRead()
        {
            if (watchTimer == null)
            {
                watchTimer = new System.Windows.Forms.Timer { Interval = 250 };
                watchTimer.Tick += delegate
                {
                    watchTimer.Stop();
                    if (writing || string.IsNullOrEmpty(watchPath) || !File.Exists(watchPath)) return;
                    try
                    {
                        string contents = File.ReadAllText(watchPath);
                        Emit(json.Serialize(new Dictionary<string, object> { { "event", "sync" }, { "text", contents } }));
                    }
                    catch (Exception) { }
                };
            }
            watchTimer.Stop();
            watchTimer.Start();
        }

        void StopWatch()
        {
            if (watcher != null)
            {
                watcher.EnableRaisingEvents = false;
                watcher.Dispose();
                watcher = null;
            }
        }

        void SetLogin(bool enabled)
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
            {
                if (key == null) return;
                if (enabled) key.SetValue("Daymark", "\"" + Application.ExecutablePath + "\"");
                else key.DeleteValue("Daymark", false);
            }
        }

        void BeginResize()
        {
            Native.ReleaseCapture();
            resizing = true;
            resizeMouse = Cursor.Position;
            resizeStart = Size;
            if (resizeTimer == null)
            {
                resizeTimer = new System.Windows.Forms.Timer { Interval = 16 };
                resizeTimer.Tick += OnResizeTick;
            }
            resizeTimer.Start();
        }

        void OnResizeTick(object sender, EventArgs e)
        {
            if (!resizing) return;
            if (Control.MouseButtons != MouseButtons.Left)
            {
                resizing = false;
                resizeTimer.Stop();
                SaveBounds();
                return;
            }
            Point now = Cursor.Position;
            Size = Clamp(resizeStart.Width + now.X - resizeMouse.X, resizeStart.Height + now.Y - resizeMouse.Y);
            ApplyShape();
        }

        void ApplyShape()
        {
            if (!IsHandleCreated || Width < 2 || Height < 2) return;
            int radius = Math.Min(44, Math.Min(Width / 2, Height / 2));
            IntPtr region = Native.CreateRoundRectRgn(0, 0, Width + 1, Height + 1, radius * 2, radius * 2);
            Native.SetWindowRgn(this.Handle, region, true);
        }

        Size Clamp(int width, int height)
        {
            Rectangle area = Screen.FromControl(this).WorkingArea;
            int nextWidth = Math.Min(720, Math.Max(300, width));
            int nextHeight = Math.Min(980, Math.Max(480, height));
            nextWidth = Math.Min(nextWidth, area.Width - 16);
            nextHeight = Math.Min(nextHeight, area.Height - 16);
            return new Size(nextWidth, nextHeight);
        }

        Rectangle LoadBounds()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            int width = 360;
            int height = Math.Min(680, Math.Max(520, area.Height - 48));
            var fallback = new Rectangle(area.Right - width - 20, area.Top + 20, width, height);
            try
            {
                string path = Path.Combine(dataDir, "bounds.json");
                if (!File.Exists(path)) return fallback;
                var saved = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
                int x = Convert.ToInt32(saved["x"]);
                int y = Convert.ToInt32(saved["y"]);
                int w = Convert.ToInt32(saved["width"]);
                int h = Convert.ToInt32(saved["height"]);
                if (x + 24 < area.Left || x + 24 > area.Right || y + 16 < area.Top || y + 16 > area.Bottom) return fallback;
                Size size = Clamp(w, h);
                return new Rectangle(x, y, size.Width, size.Height);
            }
            catch (Exception)
            {
                return fallback;
            }
        }

        void ApplyBounds(Rectangle bounds)
        {
            Bounds = bounds;
        }

        void SaveBounds()
        {
            if (!ready || !Visible || WindowState != FormWindowState.Normal) return;
            try
            {
                var saved = new Dictionary<string, object> {
                    { "x", Left }, { "y", Top }, { "width", Width }, { "height", Height }
                };
                File.WriteAllText(Path.Combine(dataDir, "bounds.json"), json.Serialize(saved));
            }
            catch (Exception) { }
        }

        Icon LoadIcon()
        {
            string ico = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Daymark.ico");
            if (File.Exists(ico)) return new Icon(ico);
            string png = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "app", "icon-512.png");
            if (!File.Exists(png)) return SystemIcons.Application;
            using (var bmp = new Bitmap(png))
            {
                return Icon.FromHandle(bmp.GetHicon());
            }
        }

        void ShowWidget()
        {
            ready = true;
            Show();
            WindowState = FormWindowState.Normal;
            Activate();
            Emit("{\"event\":\"focus-add\"}");
        }

        void Quit()
        {
            quitting = true;
            ready = true;
            Close();
        }

        void OnClosing(object sender, FormClosingEventArgs e)
        {
            if (!quitting)
            {
                e.Cancel = true;
                Hide();
                return;
            }
            Native.UnregisterHotKey(this.Handle, 1);
            StopWatch();
            tray.Visible = false;
            tray.Dispose();
        }
    }
}
