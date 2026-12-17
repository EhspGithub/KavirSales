#![windows_subsystem = "windows"]
use std::{io::{BufRead, BufReader}, process::{Child,Command,Stdio},sync::mpsc,time::Duration};
use tauri::{Manager,WebviewUrl,WebviewWindowBuilder,Url};

struct Engine(Child);
impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn main() {
    tauri::Builder::default().setup(|app| {
        let exe = app.path().resource_dir()?.join("engine").join("KavirSales.exe");
        let mut engine = Engine(Command::new(exe).arg("--tauri-engine")
            .stdout(Stdio::piped()).spawn()?);
        let pipe = engine.0.stdout.take().ok_or("pipe unavailable")?;
        let (tx,rx)=mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                if let Some(value) = line.strip_prefix("KAVIR ") {
                    let _ = tx.send(value.to_owned());
                    break;
                }
            }
        });
        let token_url = rx.recv_timeout(Duration::from_secs(20))
            .map_err(|_| "Close other KavirSales windows and try again")?;
        let url = Url::parse(&token_url)?;
        if url.scheme()!="http" || url.host_str()!=Some("127.0.0.1") || url.port().is_none()
            || url.fragment().map(str::len)!=Some(64) {return Err("invalid engine address".into());}
        let origin=url.origin();
        app.manage(engine);
        WebviewWindowBuilder::new(app,"main",WebviewUrl::External(url))
            .title(concat!("KavirSales Tauri v",env!("CARGO_PKG_VERSION")))
            .inner_size(1210.,840.).min_inner_size(900.,670.)
            .on_navigation(move |next| next.origin()==origin)
            .build()?;
        Ok(())
    }).run(tauri::generate_context!()).expect("Close other KavirSales windows and retry");
}
