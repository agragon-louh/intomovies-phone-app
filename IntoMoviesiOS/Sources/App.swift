import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.backgroundColor = .black
        w.rootViewController = BrowserViewController()
        w.makeKeyAndVisible()
        window = w
        return true
    }
}

/// A WKWebView locked to intomovies.vercel.app, with popups, redirects and ad hosts blocked.
final class BrowserViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {

    static let homeURL = URL(string: "https://intomovies.vercel.app/")!
    static let homeHost = "intomovies.vercel.app"

    /// Hosts the site needs; never blocked even if the list says otherwise.
    static let neverBlock = ["intomovies.vercel.app", "vidsrc.to", "vidnest.fun", "megaplay.buzz",
                             "embedwave.cc", "cinesrc.st", "image.tmdb.org", "graphql.anilist.co",
                             "fonts.googleapis.com", "fonts.gstatic.com"]

    private var webView: WKWebView!
    private let refresh = UIRefreshControl()

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true                  // play in the page, not straight to fullscreen
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        if #available(iOS 15.4, *) {
            config.preferences.isElementFullscreenEnabled = true // keep the site's player in fullscreen where iOS allows it
        }

        // Gestures, popup guard and layout fixes, in every frame (including the nested player frames).
        if let url = Bundle.main.url(forResource: "player", withExtension: "js"),
           let js = try? String(contentsOf: url, encoding: .utf8) {
            config.userContentController.addUserScript(
                WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        }

        webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true      // swipe from the edge to go back
        webView.allowsLinkPreview = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        // Pull down at the top of the page to reload.
        refresh.tintColor = .white
        refresh.addTarget(self, action: #selector(reload), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        // Ad blocking runs inside WebKit for every frame; load the page once the rules are ready.
        Blocker.load { [weak self] list in
            if let list { config.userContentController.add(list) }
            self?.webView.load(URLRequest(url: Self.homeURL))
        }
    }

    @objc private func reload() { webView.reload() }

    // Main window only shows the site; player frames may load anything the blocker allows.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let isMain = action.targetFrame?.isMainFrame ?? true
        guard isMain, let url = action.request.url else { return decisionHandler(.allow) }
        if url.scheme == "about" { return decisionHandler(.allow) }
        let ok = url.scheme == "https" && url.host?.lowercased() == Self.homeHost
        decisionHandler(ok ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { refresh.endRefreshing() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { refresh.endRefreshing() }

    // Popups / new windows are never opened.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }

    // No camera or microphone for anyone.
    @available(iOS 15.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) { decisionHandler(.deny) }
}

/// Builds a WebKit content-blocking rule list from blocklist.txt plus the ad-loader URL shapes.
enum Blocker {
    static func load(_ done: @escaping (WKContentRuleList?) -> Void) {
        var rules: [[String: Any]] = []

        func esc(_ s: String) -> String {
            s.replacingOccurrences(of: ".", with: "\\.").replacingOccurrences(of: "-", with: "\\-")
        }
        func block(_ filter: String) {
            rules.append(["trigger": ["url-filter": filter], "action": ["type": "block"]])
        }

        if let url = Bundle.main.url(forResource: "blocklist", withExtension: "txt"),
           let text = try? String(contentsOf: url, encoding: .utf8) {
            for raw in text.split(whereSeparator: \.isNewline) {
                let line = raw.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)[0]
                    .trimmingCharacters(in: .whitespaces).lowercased()
                guard !line.isEmpty, !BrowserViewController.neverBlock.contains(line) else { continue }
                block("^https?://([^/]*\\.)?\(esc(line))[:/]")
            }
        }

        // Ad loaders rotate domains but keep these URL shapes: /14, /7/<hex>, /11/H4sI..., /pixel/sbs, /sb/notifications/
        block("^https?://[^/]+/[0-9][0-9]?/?$")
        block("^https?://[^/]+/[0-9][0-9]?/?\\?")
        block("^https?://[^/]+/[0-9][0-9]?/[0-9a-f]+$")
        block("^https?://[^/]+/[0-9][0-9]?/H4sI")
        block("^https?://[^/]+/pixel/sbs")
        block("^https?://[^/]+/sb/notifications/")

        // ...but never for the hosts the site and its players need (later rules win).
        for host in BrowserViewController.neverBlock {
            rules.append(["trigger": ["url-filter": "^https?://([^/]*\\.)?\(esc(host))[:/]"],
                          "action": ["type": "ignore-previous-rules"]])
        }

        guard let data = try? JSONSerialization.data(withJSONObject: rules),
              let json = String(data: data, encoding: .utf8) else { return done(nil) }
        WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "IntoMoviesShield", encodedContentRuleList: json) { list, error in
            if let error { NSLog("IntoMovies blocker failed to compile: \(error)") }
            DispatchQueue.main.async { done(list) }
        }
    }
}
