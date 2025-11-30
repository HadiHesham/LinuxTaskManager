#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use sysinfo::System;
use std::collections::HashMap;

#[derive(Serialize)]
struct ProcessInfo {
    pid: String,
    name: String,
    cpu: f32,
    memory_kb: u64,
}

#[derive(Serialize)]
struct ProcessDetails {
    pid: String,
    name: String,
    cpu: f32,
    memory_kb: u64,
    status: String,
    executable: String,
    cwd: String,
    cmdline: Vec<String>,
}

#[derive(Serialize)]
struct ProcessTreeNode {
    pid: String,
    name: String,
    children: Vec<ProcessTreeNode>,
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

/// ✅ EXACT SAME KILL LOGIC YOU LIKED, BUT FACTORED INTO A FUNCTION
fn kill_pid_num(pid_num: libc::pid_t) -> bool {
    unsafe {
        // First try SIGTERM (polite)
        let _ = libc::kill(pid_num, libc::SIGTERM);
        // Then SIGKILL (hard kill)
        libc::kill(pid_num, libc::SIGKILL) == 0
    }
}

#[tauri::command]
fn list_processes() -> Vec<ProcessInfo> {
    let mut sys = System::new_all();
    sys.refresh_all();

    let mut processes: Vec<ProcessInfo> = sys
        .processes()
        .iter()
        .map(|(pid, process)| ProcessInfo {
            pid: pid.to_string(),
            name: process.name().to_string_lossy().into_owned(),
            cpu: process.cpu_usage(),
            memory_kb: process.memory(),
        })
        .collect();

    processes.sort_by(|a, b| a.pid.cmp(&b.pid));
    processes
}

#[tauri::command]
fn get_process_details(pid: String) -> Option<ProcessDetails> {
    let mut sys = System::new_all();
    sys.refresh_all();

    for (p_pid, process) in sys.processes() {
        if p_pid.to_string() == pid {
            let executable = process
                .exe()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| String::from("(unknown)"));

            let cwd = process
                .cwd()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|| String::from("(unknown)"));

            let cmdline = process
                .cmd()
                .iter()
                .map(|s| s.to_string_lossy().into_owned())
                .collect();

            return Some(ProcessDetails {
                pid: p_pid.to_string(),
                name: process.name().to_string_lossy().into_owned(),
                cpu: process.cpu_usage(),
                memory_kb: process.memory(),
                status: format!("{:?}", process.status()),
                executable,
                cwd,
                cmdline,
            });
        }
    }

    None
}


#[tauri::command]
fn kill_by_PID(pid: String) -> u32 {
    let mut sys = System::new_all();
    sys.refresh_all();

    let mut killed = 0u32;

    // We really want to match by PID string,
    // not by process *name*.
    for (p_pid, _process) in sys.processes() {
        if p_pid.to_string() == pid {
            if let Ok(pid_num) = pid.parse::<libc::pid_t>() {
                if kill_pid_num(pid_num) {
                    killed += 1;
                }
            }
        }
    }

    killed
}

#[tauri::command]
fn suspend_process(pid: String) -> bool {
    let Ok(pid_num) = pid.parse::<libc::pid_t>() else {
        return false;
    };

    let res = unsafe { libc::kill(pid_num, libc::SIGSTOP) };
    res == 0
}

#[tauri::command]
fn resume_process(pid: String) -> bool {
    let Ok(pid_num) = pid.parse::<libc::pid_t>() else {
        return false;
    };

    let res = unsafe { libc::kill(pid_num, libc::SIGCONT) };
    res == 0
}

#[tauri::command]
fn get_process_tree(pid: String) -> Option<ProcessTreeNode> {
    let mut sys = System::new_all();
    sys.refresh_all();

    let mut name_map: HashMap<String, String> = HashMap::new();
    let mut children_map: HashMap<String, Vec<String>> = HashMap::new();
    let mut parent_map: HashMap<String, String> = HashMap::new();

    for (p_pid, process) in sys.processes() {
        let pid_str = p_pid.to_string();
        name_map.insert(
            pid_str.clone(),
            process.name().to_string_lossy().into_owned(),
        );

        if let Some(parent_pid) = process.parent() {
            let parent_str = parent_pid.to_string();
            children_map
                .entry(parent_str.clone())
                .or_default()
                .push(pid_str.clone());
            parent_map.insert(pid_str, parent_str);
        }
    }

    fn build_node(
        pid_str: &str,
        name_map: &HashMap<String, String>,
        children_map: &HashMap<String, Vec<String>>,
    ) -> Option<ProcessTreeNode> {
        let name = name_map.get(pid_str)?.clone();
        let child_pids = children_map
            .get(pid_str)
            .cloned()
            .unwrap_or_else(Vec::new);

        let mut child_nodes = Vec::new();
        for child_pid in child_pids {
            if let Some(node) = build_node(&child_pid, name_map, children_map) {
                child_nodes.push(node);
            }
        }

        Some(ProcessTreeNode {
            pid: pid_str.to_string(),
            name,
            children: child_nodes,
        })
    }

    if !name_map.contains_key(&pid) {
        return None;
    }

    // walk up to root ancestor for this pid
    let mut root_pid = pid.clone();
    let mut current = pid.clone();
    while let Some(parent) = parent_map.get(&current) {
        root_pid = parent.clone();
        current = parent.clone();
    }

    build_node(&root_pid, &name_map, &children_map)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            greet,
            list_processes,
            get_process_details,
            kill_by_PID,
            suspend_process,
            resume_process,
            get_process_tree
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
