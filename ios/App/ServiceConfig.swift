import Foundation

enum ServiceConfig {
    // Set the two URLs in ServiceConfig.plist when building for the VPS.
    private static let values: [String: String] = {
        guard let url = Bundle.main.url(forResource: "ServiceConfig", withExtension: "plist"),
              let data = try? Data(contentsOf: url),
              let result = try? PropertyListDecoder().decode([String:String].self, from: data) else { return [:] }
        return result
    }()
    static let vps = values["Mode"] == "vps"
    static let site = URL(string: values["SiteURL"] ?? "https://prostoyy17.github.io/Dostavka/")!
    static let api = URL(string: values["APIURL"] ?? "https://mayrmarket-order-test.zanyburl3.chatgpt.site/")!
}
