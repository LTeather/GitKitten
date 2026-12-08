//! A minimised window gives memory back. Windows' WebView2 neither hides its page nor
//! releases memory by itself when the window it is in is minimised.
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, Window, WindowEvent};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Controller, ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL, COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC,
};
use windows_core::{Interface, Result};

static MINIMISED: AtomicBool = AtomicBool::new(false);

/// Minimising and restoring both arrive as a change of size.
pub fn window_event(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Resized(_)) {
        return;
    }
    let Ok(minimised) = window.is_minimized() else {
        return;
    };
    if MINIMISED.swap(minimised, Ordering::SeqCst) == minimised {
        return;
    }
    let focused = window.is_focused().unwrap_or(false);
    if let Some(webview) = window.app_handle().get_webview_window(window.label()) {
        let _ = webview.with_webview(move |webview| {
            // Saving memory is a bonus, so failing to is not worth reporting.
            let _ = apply(&webview.controller(), minimised, focused);
        });
    }
}

fn apply(controller: &ICoreWebView2Controller, minimised: bool, focused: bool) -> Result<()> {
    // SAFETY: `with_webview` runs this on the thread the controller belongs to.
    unsafe {
        // The page sees `document.hidden`, and pauses its refreshes. Scripts keep running,
        // so notifications still arrive.
        controller.SetIsVisible(!minimised)?;
        if !minimised && focused {
            // The window got its focus back while the page could not take it.
            controller.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC)?;
        }
        // Older WebView2 runtimes do not have this.
        controller
            .CoreWebView2()?
            .cast::<ICoreWebView2_19>()?
            .SetMemoryUsageTargetLevel(if minimised {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            })
    }
}
