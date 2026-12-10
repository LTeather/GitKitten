//! The macOS menu bar. Its items run in the frontend, which also decides which
//! of them are available; until it does, GitKitten's own items are disabled.
use tauri::{
    menu::{
        AboutMetadata, Menu, MenuItemBuilder, MenuItemKind, Submenu, SubmenuBuilder,
        HELP_SUBMENU_ID, WINDOW_SUBMENU_ID,
    },
    AppHandle, Runtime,
};

/// Quitting asks first while Git is working, unlike the system's own item.
pub const QUIT: &str = "quit";

/// An action's ID (see `src/appMenu.ts`), label and keys; an empty ID separates.
type Item = (&'static str, &'static str, &'static str);
const LINE: Item = ("", "", "");

const APP: &[Item] = &[
    ("check_updates", "Check for Updates…", ""),
    LINE,
    ("settings", "Settings…", "Cmd+,"),
];
const FILE: &[Item] = &[
    ("new_repository", "New Repository…", "Cmd+N"),
    LINE,
    ("open", "Add Local Repository…", "Cmd+O"),
    ("clone", "Clone Repository…", "Cmd+Shift+O"),
];
const EDIT: &[Item] = &[("find", "Find…", "Cmd+F")];
const VIEW: &[Item] = &[
    ("palette", "Command Palette…", "Cmd+K"),
    LINE,
    ("back", "Back", "Cmd+["),
    ("forward", "Forward", "Cmd+]"),
    LINE,
    ("changes", "Changes", "Cmd+1"),
    ("history", "History", "Cmd+2"),
    ("branches", "Repository", "Cmd+3"),
    LINE,
    ("pulls", "Pull Requests", "Cmd+4"),
    ("issues", "Issues", "Cmd+5"),
    ("actions", "Actions", "Cmd+6"),
    ("releases", "Releases", "Cmd+7"),
    ("security", "Security Alerts", ""),
    LINE,
    ("activity", "Activity Log", ""),
    ("refresh", "Refresh", "Cmd+R"),
    ("previous_repository", "Previous Repository", ""),
    LINE,
    ("zoom_in", "Zoom In", "Cmd+="),
    ("zoom_out", "Zoom Out", "Cmd+-"),
    ("zoom_reset", "Actual Size", "Cmd+0"),
];
const REPOSITORY: &[Item] = &[
    ("push", "Push", "Cmd+P"),
    ("pull", "Pull", "Cmd+Shift+P"),
    ("fetch", "Fetch", "Cmd+Shift+T"),
    ("force_push", "Force Push (with Lease)…", ""),
    LINE,
    ("view_github", "View on GitHub", "Cmd+Shift+G"),
    ("terminal", "Open in Terminal", "Ctrl+`"),
    ("reveal", "Show in Finder", "Cmd+Shift+F"),
    ("editor", "Open in External Editor", "Cmd+Shift+A"),
    LINE,
    ("undo", "Undo Last Operation…", ""),
    ("remotes", "Manage Remotes…", ""),
    ("insights", "Repository Insights…", ""),
];
const BRANCH: &[Item] = &[
    ("new_branch", "New Branch…", "Cmd+Shift+N"),
    ("switch_branch", "Switch Branch…", "Cmd+B"),
    ("rename_branch", "Rename Current Branch…", "Cmd+Shift+R"),
    LINE,
    ("stash", "Stash All Changes…", "Cmd+Shift+S"),
    ("merge", "Merge into Current Branch…", "Cmd+Shift+M"),
    ("cleanup_branches", "Clean Up Branches…", ""),
    ("recover_commits", "Recover Lost Commits…", ""),
    LINE,
    ("create_pull", "Create Pull Request…", ""),
];
const HELP: &[Item] = &[
    ("help", "Keyboard Shortcuts", "Cmd+/"),
    LINE,
    ("website", "GitKitten on GitHub", ""),
    ("report_issue", "Report an Issue…", ""),
];
const MENUS: [&[Item]; 7] = [APP, FILE, EDIT, VIEW, REPOSITORY, BRANCH, HELP];

pub fn is_action(id: &str) -> bool {
    !id.is_empty()
        && MENUS
            .iter()
            .any(|menu| menu.iter().any(|item| item.0 == id))
}

fn add<'m, R: Runtime>(
    app: &'m AppHandle<R>,
    mut menu: SubmenuBuilder<'m, R, AppHandle<R>>,
    items: &[Item],
) -> tauri::Result<SubmenuBuilder<'m, R, AppHandle<R>>> {
    for (id, label, keys) in items {
        if id.is_empty() {
            menu = menu.separator();
            continue;
        }
        let mut item = MenuItemBuilder::with_id(*id, label).enabled(false);
        if !keys.is_empty() {
            item = item.accelerator(keys);
        }
        menu = menu.item(&item.build(app)?);
    }
    Ok(menu)
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let package = app.package_info();
    let about = AboutMetadata {
        name: Some(package.name.clone()),
        version: Some(package.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };
    let submenu = |title: &str| SubmenuBuilder::new(app, title);
    let application = add(app, submenu(&package.name).about(Some(about)), APP)?
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(
            &MenuItemBuilder::with_id(QUIT, format!("Quit {}", package.name))
                .accelerator("Cmd+Q")
                .build(app)?,
        )
        .build()?;
    // The standard editing items are what make ⌘C and ⌘V work in text fields.
    let edit = submenu("Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator();
    let window = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .separator()
        .bring_all_to_front()
        .build()?;
    let help = SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, "Help");
    Menu::with_items(
        app,
        &[
            &application,
            &add(app, submenu("File"), FILE)?.build()?,
            &add(app, edit, EDIT)?.build()?,
            &add(app, submenu("View"), VIEW)?
                .separator()
                .fullscreen()
                .build()?,
            &add(app, submenu("Repository"), REPOSITORY)?.build()?,
            &add(app, submenu("Branch"), BRANCH)?.build()?,
            &window,
            &add(app, help, HELP)?.build()?,
        ],
    )
}

/// Enable exactly the given actions, leaving the system's own items alone.
pub fn set_available<R: Runtime>(app: &AppHandle<R>, actions: &[String]) -> tauri::Result<()> {
    let Some(menu) = app.menu() else {
        return Ok(());
    };
    let items = menu.items()?;
    for submenu in items.iter().filter_map(MenuItemKind::as_submenu) {
        set_submenu(submenu, actions)?;
    }
    Ok(())
}

fn set_submenu<R: Runtime>(submenu: &Submenu<R>, actions: &[String]) -> tauri::Result<()> {
    for kind in submenu.items()? {
        if let Some(item) = kind.as_menuitem() {
            let id = item.id().as_ref();
            if is_action(id) {
                item.set_enabled(actions.iter().any(|action| action == id))?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn actions_and_keys_are_unique_and_leave_system_keys_alone() {
        let items: Vec<_> = MENUS
            .iter()
            .flat_map(|menu| menu.iter())
            .filter(|item| !item.0.is_empty())
            .collect();
        let ids: HashSet<_> = items.iter().map(|item| item.0).collect();
        assert_eq!(ids.len(), items.len());
        let mut keys: HashSet<_> = ["Z", "Shift+Z", "X", "C", "V", "A", "H", "Q", "W", "M"]
            .iter()
            .map(|key| format!("Cmd+{key}"))
            .collect();
        for item in items.iter().filter(|item| !item.2.is_empty()) {
            assert!(keys.insert(item.2.to_owned()), "{} is taken", item.2);
        }
        assert!(is_action("push") && !is_action("") && !is_action("quit"));
    }
}
