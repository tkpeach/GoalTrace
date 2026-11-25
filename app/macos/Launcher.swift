import Cocoa
import WebKit

final class Launcher: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow?
    private var webView: WKWebView?
    private var server: Process?
    private var parentInput: Pipe?
    private var output = Data()
    private var address: URL?
    private var quitting = false
    private var workspaceFile: URL?
    private let workspacePreference = "LastWorkspacePath"

    private var lastWorkspace: URL? {
        UserDefaults.standard.string(forKey: workspacePreference).map { URL(fileURLWithPath: $0) }
    }

    private var lastDirectory: URL? {
        guard let directory = lastWorkspace?.deletingLastPathComponent(),
              (try? directory.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true else { return nil }
        return directory
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let edit = NSMenu(title: "编辑")
        for (title, selector, key) in [
            ("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"),
            ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")
        ] {
            edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let main = NSMenu()
        let appItem = NSMenuItem()
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "退出 GoalTrace", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        main.addItem(appItem)
        let fileItem = NSMenuItem()
        let fileMenu = NSMenu(title: "文件")
        let switchItem = fileMenu.addItem(withTitle: "切换工作区…", action: #selector(switchWorkspace), keyEquivalent: "o")
        switchItem.target = self
        fileItem.submenu = fileMenu
        main.addItem(fileItem)
        let editItem = NSMenuItem()
        editItem.submenu = edit
        main.addItem(editItem)
        NSApp.mainMenu = main
        NSApp.activate(ignoringOtherApps: true)

        let prefix = "--workspace="
        let chosen = CommandLine.arguments.first { $0.hasPrefix(prefix) }.map {
            URL(fileURLWithPath: String($0.dropFirst(prefix.count)))
        }
        if let chosen {
            openWorkspace(chosen)
        } else if let remembered = lastWorkspace {
            if (try? remembered.resolvingSymlinksInPath().resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true {
                openWorkspace(remembered)
            } else {
                retryWorkspace("上次打开的工作区文件已移动或无法访问。请重新选择工作区。")
            }
        } else {
            openWorkspace()
        }
    }

    @objc private func switchWorkspace() {
        guard address != nil, !quitting, let file = selectWorkspace(switching: true),
              file.standardizedFileURL != workspaceFile?.standardizedFileURL else { return }
        let previousWindow = window
        window = nil
        webView = nil
        stopWorkspace()
        previousWindow?.close()
        start(file)
    }

    private func openWorkspace(_ chosen: URL? = nil) {
        guard let file = chosen ?? selectWorkspace() else {
            NSApp.terminate(nil)
            return
        }
        start(file)
    }

    private func selectWorkspace(switching: Bool = false) -> URL? {
        while true {
            let alert = NSAlert()
            alert.messageText = "选择个人工作区"
            alert.informativeText = "选择工作区目录，或直接打开已有的 .goaltrace 文件。"
            alert.addButton(withTitle: "选择工作区目录")
            alert.addButton(withTitle: "打开已有文件")
            alert.addButton(withTitle: "新建工作区文件")
            alert.addButton(withTitle: switching ? "取消" : "退出")
            switch alert.runModal() {
            case .alertFirstButtonReturn:
                if let file = selectWorkspaceDirectory() { return file }
            case .alertSecondButtonReturn:
                if let file = openWorkspaceFile() { return file }
            case .alertThirdButtonReturn:
                let panel = NSSavePanel()
                panel.directoryURL = lastDirectory
                panel.canCreateDirectories = true
                panel.nameFieldStringValue = "个人工作区.goaltrace"
                if panel.runModal() == .OK, let file = panel.url { return file }
            default:
                return nil
            }
        }
    }

    private func selectWorkspaceDirectory() -> URL? {
        let panel = NSOpenPanel()
        panel.message = "请选择存放目标、计划和行动的目录。"
        panel.prompt = "使用此目录"
        panel.directoryURL = lastDirectory
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let directory = panel.url else { return nil }

        do {
            let files = try workspaceFiles(in: directory)
            switch files.count {
            case 0:
                return directory.appendingPathComponent("个人工作区.goaltrace")
            case 1:
                return files[0]
            default:
                return openWorkspaceFile(in: directory)
            }
        } catch {
            let alert = NSAlert()
            alert.alertStyle = .warning
            alert.messageText = "无法读取这个目录"
            alert.informativeText = "请选择一个有访问权限的目录。"
            alert.runModal()
            return nil
        }
    }

    private func openWorkspaceFile(in directory: URL? = nil) -> URL? {
        let panel = NSOpenPanel()
        panel.directoryURL = directory ?? lastDirectory
        panel.message = directory == nil ? "请选择已有的工作区文件。" : "此目录有多个工作区，请选择要打开的文件。"
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        return panel.runModal() == .OK ? panel.url : nil
    }

    private func start(_ file: URL) {
        guard let resources = Bundle.main.resourceURL else {
            fail("应用资源不完整。")
            return
        }
        let process = Process()
        process.executableURL = resources.appendingPathComponent("runtime/node")
        process.arguments = [resources.appendingPathComponent("workspace/app/cli.js").path, file.path]
        let input = Pipe()
        let stdout = Pipe()
        process.standardInput = input
        process.standardOutput = stdout
        process.standardError = FileHandle.nullDevice
        var environment = ProcessInfo.processInfo.environment
        environment.removeValue(forKey: "NODE_OPTIONS")
        environment.removeValue(forKey: "NODE_PATH")
        environment["GOALTRACE_PARENT_PIPE"] = "1"
        process.environment = environment

        stdout.fileHandleForReading.readabilityHandler = { [weak self, weak process] handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async {
                guard let self, let process, self.server === process else { return }
                self.receive(data)
            }
        }
        process.terminationHandler = { [weak self] process in
            DispatchQueue.main.async {
                guard let self, self.server === process, self.address != nil, !self.quitting else { return }
                self.fail("工作区服务已停止。请重新打开应用。")
            }
        }
        do {
            try process.run()
            server = process
            parentInput = input
            workspaceFile = file
        } catch {
            stdout.fileHandleForReading.readabilityHandler = nil
            fail("无法启动随应用提供的运行时。")
        }
    }

    private func receive(_ data: Data) {
        guard address == nil, !quitting else { return }
        if data.isEmpty {
            retryWorkspace("工作区服务在启动时停止。请选择另一处位置，或重新打开应用。")
            return
        }
        output.append(data)
        guard let end = output.firstIndex(of: 10) else { return }
        let line = String(decoding: output[..<end], as: UTF8.self)
        if line.hasPrefix("ERROR ") {
            retryWorkspace(String(line.dropFirst(6)))
            return
        }
        let urlText = line.split(separator: " ").last.map(String.init) ?? ""
        guard let url = URL(string: urlText), url.scheme == "http", url.host == "127.0.0.1", url.port != nil else {
            fail("工作区服务返回了无效地址。")
            return
        }
        address = url
        if let workspaceFile {
            UserDefaults.standard.set(workspaceFile.path, forKey: workspacePreference)
        }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        view.uiDelegate = self
        webView = view
        let wrapper = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1180, height: 760),
            styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
        )
        wrapper.title = "GoalTrace"
        wrapper.isReleasedWhenClosed = false
        wrapper.minSize = NSSize(width: 420, height: 500)
        wrapper.contentView = view
        wrapper.center()
        window = wrapper
        wrapper.makeKeyAndOrderFront(nil)
        view.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let allowed = url?.scheme == "http" && url?.host == address?.host && url?.port == address?.port
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Startup panels can close while the workspace service is still opening.
        return window != nil
    }

    func applicationWillTerminate(_ notification: Notification) {
        quitting = true
        stopWorkspace()
    }

    private func stopWorkspace() {
        let previous = server
        server = nil
        address = nil
        workspaceFile = nil
        try? parentInput?.fileHandleForWriting.close()
        parentInput = nil
        if let previous, previous.isRunning { previous.terminate() }
        output.removeAll()
    }

    private func retryWorkspace(_ message: String) {
        stopWorkspace()
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "无法打开工作区"
        alert.informativeText = message
        alert.addButton(withTitle: "重新选择")
        alert.addButton(withTitle: "退出")
        if alert.runModal() == .alertFirstButtonReturn {
            openWorkspace()
        } else {
            NSApp.terminate(nil)
        }
    }

    private func fail(_ message: String) {
        guard !quitting else { return }
        quitting = true
        let alert = NSAlert()
        alert.alertStyle = .critical
        alert.messageText = "GoalTrace"
        alert.informativeText = message
        alert.runModal()
        NSApp.terminate(nil)
    }
}

private func workspaceFiles(in directory: URL) throws -> [URL] {
    try FileManager.default.contentsOfDirectory(
        at: directory, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles]
    ).filter { file in
        guard file.pathExtension.lowercased() == "goaltrace" else { return false }
        return try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true
    }
}

let application = NSApplication.shared
let launcher = Launcher()
application.setActivationPolicy(.regular)
application.delegate = launcher
application.run()
