import SwiftUI

struct LaunchIntro: View {
    @State private var shop: Shop?
    @State private var failed = false
    @State private var attempt = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showing = true
    @State private var leaving = false
    @State private var started: TimeInterval?
    @State private var filmFinished = false

    // The simulator film runs this same scene slowly so recording can sample fast movement.
    private var filming: Bool {
        #if targetEnvironment(simulator)
        return ProcessInfo.processInfo.arguments.contains("-CaptureIntro")
        #else
        return false
        #endif
    }
    private var speedScale: Double { filming ? 5 : 1 }

    var body: some View {
        ZStack {
            if let shop { Market(shop: shop).accessibilityHidden(showing).allowsHitTesting(!showing) }
            if showing {
                TimelineView(.animation(minimumInterval: 1.0 / 60, paused: reduceMotion || failed || leaving)) { _ in
                    let t = started.map { (ProcessInfo.processInfo.systemUptime - $0) / speedScale } ?? 0
                    LaunchArtwork(time: reduceMotion || failed || leaving ? 2 : t)
                }
                .ignoresSafeArea()
                .offset(y: leaving && !reduceMotion ? -14 : 0)
                .opacity(leaving ? 0 : 1)
                if failed {
                    VStack(spacing: 10) {
                        Text("Не удалось открыть каталог")
                        Button("Повторить") { attempt += 1 }
                    }.foregroundStyle(.white).offset(y: 100)
                }
            }
            if filming && started == nil { Color(red: 0, green: 1, blue: 0).ignoresSafeArea() }
            if filming && filmFinished { Color(red: 1, green: 0, blue: 1).ignoresSafeArea() }
        }
        .statusBarHidden(showing)
        .task(id: attempt) {
            guard showing else { return }
            failed = false
            let loading = Task.detached(priority: .userInitiated) { try Shop.startupCatalog() }
            do {
                if filming { try await Task.sleep(for: .seconds(1.2)) }
                started = ProcessInfo.processInfo.systemUptime
                try await Task.sleep(for: .seconds((reduceMotion ? 0.12 : 2.05) * speedScale))
                let snapshot = try await loading.value
                try Task.checkCancellation()
                shop = Shop(snapshot: snapshot)
                // Mount the storefront before revealing it through the branded surface.
                try await Task.sleep(for: .milliseconds(40))
                let fade = (reduceMotion ? 0.15 : 0.40) * speedScale
                withAnimation(.easeInOut(duration: fade)) { leaving = true }
                try await Task.sleep(for: .seconds(fade))
                showing = false
                if filming {
                    try await Task.sleep(for: .seconds(0.12 * speedScale))
                    filmFinished = true
                }
            } catch is CancellationError { loading.cancel() }
            catch { failed = true }
        }
    }
}
