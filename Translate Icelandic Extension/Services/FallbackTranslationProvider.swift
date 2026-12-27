//
//  FallbackTranslationProvider.swift
//  Translate Icelandic Extension
//
//  Zero-config backend used when no Azure key is set, so the extension works the
//  moment it's installed. MyMemory is free and keyless but rate-limited and lower
//  quality. It takes one text per request; a few run at once so a full page batch
//  finishes inside the content script's 20s timeout. Set an Azure key for real
//  reading volume.
//

import Foundation

struct FallbackTranslationProvider: TranslationProvider {
    private static let endpoint = "https://api.mymemory.translated.net/get"

    private static let parallel = 4

    /// A text that failed comes back as "", which background.js never caches, so it is
    /// retried later. Throws only if every text failed, so the user sees a toast.
    func translate(_ texts: [String], from: String, to: String) async throws -> [String] {
        let langPair = "\(from)|\(to)"
        var out = [String](repeating: "", count: texts.count)
        var failures = 0
        var lastError: Error?

        await withTaskGroup(of: (Int, Result<String, Error>).self) { group in
            func start(_ i: Int) {
                group.addTask {
                    do { return (i, .success(try await translateOne(texts[i], langPair: langPair))) }
                    catch { return (i, .failure(error)) }
                }
            }
            var next = min(Self.parallel, texts.count)
            for i in 0..<next { start(i) }
            for await (i, result) in group {
                switch result {
                case .success(let text): out[i] = text
                case .failure(let error): failures += 1; lastError = error
                }
                if next < texts.count { start(next); next += 1 }
            }
        }

        if let lastError, failures == texts.count { throw lastError }
        return out
    }

    private func translateOne(_ text: String, langPair: String) async throws -> String {
        guard !text.isEmpty else { return "" }
        var comps = URLComponents(string: Self.endpoint)!
        comps.queryItems = [
            URLQueryItem(name: "q", value: text),
            URLQueryItem(name: "langpair", value: langPair),
        ]
        // URLComponents leaves "+" as is, which the server would read as a space.
        comps.percentEncodedQuery = comps.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        var req = URLRequest(url: comps.url!)
        req.timeoutInterval = 15
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse else { throw TranslationError.badResponse }
        guard (200..<300).contains(http.statusCode) else {
            throw TranslationError.http(http.statusCode, "")
        }
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rd = obj["responseData"] as? [String: Any],
              let translated = rd["translatedText"] as? String else {
            throw TranslationError.badResponse
        }
        // Quota and length errors arrive as HTTP 200 with the message in place of the
        // translation, and a status that is sometimes a number and sometimes a string.
        guard let status = obj["responseStatus"], "\(status)" == "200" else {
            throw TranslationError.rejected(translated)
        }
        return translated
    }
}
