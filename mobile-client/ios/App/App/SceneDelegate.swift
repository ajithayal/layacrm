import UIKit
import WebKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = EmployeeController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}


final class EmployeeController: UIViewController, WKNavigationDelegate {
    private var server: URL?
    private var browser: WKWebView?
    private let address = UITextField()
    private let stack = UIStackView()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.094, green: 0.161, blue: 0.325, alpha: 1)
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        let area = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: area.trailingAnchor),
            stack.topAnchor.constraint(equalTo: area.topAnchor),
            stack.bottomAnchor.constraint(equalTo: area.bottomAnchor)
        ])
        if let value = UserDefaults.standard.string(forKey: "server"), let url = valid(value) {
            connect(url)
        } else { setup() }
    }

    private func reset() {
        stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
    }

    private func setup() {
        reset()
        stack.isLayoutMarginsRelativeArrangement = true
        stack.layoutMargins = UIEdgeInsets(top: 44, left: 24, bottom: 24, right: 24)
        let title = UILabel()
        title.font = .preferredFont(forTextStyle: .largeTitle)
        title.textColor = .white
        title.text = "LAYA Employee"
        let help = UILabel()
        help.textColor = .white
        help.numberOfLines = 0
        help.text = "Enter the secure CRM address provided by your organization."
        address.borderStyle = .roundedRect
        address.keyboardType = .URL
        address.autocorrectionType = .no
        address.autocapitalizationType = .none
        address.placeholder = "https://crm.example.org"
        let button = UIButton(type: .system)
        button.setTitle("Connect to CRM", for: .normal)
        button.setTitleColor(.white, for: .normal)
        button.backgroundColor = .systemRed
        button.layer.cornerRadius = 8
        button.heightAnchor.constraint(equalToConstant: 48).isActive = true
        button.addTarget(self, action: #selector(confirm), for: .touchUpInside)
        [title,help,address,button,UIView()].forEach { stack.addArrangedSubview($0) }
    }

    private func valid(_ raw: String) -> URL? {
        guard let u = URL(string: raw), u.scheme?.lowercased() == "https", let host = u.host, !host.isEmpty,
              u.user == nil, u.password == nil, u.query == nil, u.fragment == nil,
              u.path.isEmpty || u.path == "/" else { return nil }
        return u
    }

    @objc private func confirm() {
        let url = valid(address.text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "")
        let dialog = UIAlertController(title: "Confirm organization server", message: url?.absoluteString ?? "Use a complete HTTPS address without a path.", preferredStyle: .alert)
        if let url = url {
            dialog.addAction(UIAlertAction(title: "Connect", style: .default) { _ in self.connect(url) })
        }
        dialog.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        present(dialog, animated: true)
    }

    private func connect(_ url: URL) {
        server = url
        reset()
        stack.isLayoutMarginsRelativeArrangement = false
        let bar = UIButton(type: .system)
        bar.setTitle((url.host ?? "") + "  ·  Change server", for: .normal)
        bar.setTitleColor(.white, for: .normal)
        bar.addTarget(self, action: #selector(change), for: .touchUpInside)
        let web = WKWebView()
        web.navigationDelegate = self
        web.allowsBackForwardNavigationGestures = true
        stack.addArrangedSubview(bar)
        stack.addArrangedSubview(web)
        browser = web
        web.load(URLRequest(url: url))
    }

    @objc private func change() {
        let dialog = UIAlertController(title: "Clear this app’s local sign-in?", message: nil, preferredStyle: .alert)
        dialog.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        dialog.addAction(UIAlertAction(title: "Change server", style: .destructive) { _ in
            self.browser?.stopLoading()
            self.browser?.navigationDelegate = nil
            self.browser = nil
            self.server = nil
            UserDefaults.standard.removeObject(forKey: "server")
            WKWebsiteDataStore.default().removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
                self.setup()
            }
        })
        present(dialog, animated: true)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let root = server, url.scheme == "https",
            url.host?.lowercased() == root.host?.lowercased(), (url.port ?? 443) == (root.port ?? 443),
            url.user == nil, url.password == nil else { decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        UserDefaults.standard.set(server?.absoluteString, forKey: "server")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let alert = UIAlertController(title: "Connection failed", message: "Check the server address, connection and certificate.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}
