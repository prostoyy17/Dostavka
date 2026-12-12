import SwiftUI

/// All positions are driven by elapsed time, independently of the screen refresh rate.
struct LaunchArtwork: View {
    let time: Double
    private func phase(_ start: Double, _ end: Double) -> CGFloat {
        let t = CGFloat(min(1, max(0, (time - start) / (end - start))))
        return t * t * t * (t * (6 * t - 15) + 10)
    }

    var body: some View {
        GeometryReader { screen in
            let w = screen.size.width
            let h = screen.size.height
            let unit = min(w / 390, h / 650, 1.18)
            let rise = phase(-0.08, 0.95)
            let settle = phase(0.88, 1.78)
            let title = phase(1.54, 1.92)
            let glint = phase(0.08, 1.32)
            let center = CGPoint(x: w * 0.5, y: h * 0.49)
            let side = unit * (116 + 24 * rise - 76 * settle)
            ZStack {
                LinearGradient(colors: [Color(hex: "071231"), Color(hex: "122D73"), Color(hex: "081A47")],
                               startPoint: .topLeading, endPoint: .bottomTrailing)
                RadialGradient(colors: [Color(hex: "436FFF").opacity(0.64 * rise), .clear],
                               center: UnitPoint(x: 0.35 + 0.28 * glint, y: 0.5),
                               startRadius: 0, endRadius: min(w, h) * 0.82)
                Text("МайрМаркет")
                    .font(type(36 * unit, 700)).tracking(-1.1 * unit)
                    .foregroundStyle(.white).fixedSize()
                    .mask(alignment: .leading) {
                        GeometryReader { g in Rectangle().frame(width: g.size.width * title) }
                    }
                    .position(x: center.x + 42 * unit, y: center.y + 8 * unit * (1 - title))
                Image("LaunchMark")
                    .resizable().aspectRatio(contentMode: .fit)
                    .frame(width: side, height: side)
                    .overlay {
                        LinearGradient(colors: [.clear, .white.opacity(0.28), .clear],
                                       startPoint: .leading, endPoint: .trailing)
                            .frame(width: side * 0.36, height: side * 1.6)
                            .rotationEffect(.degrees(24))
                            .offset(x: side * (-0.95 + 1.9 * glint))
                            .frame(width: side, height: side)
                            .mask(Image("LaunchMark").resizable())
                    }
                    .shadow(color: Color(hex: "062487").opacity(0.22), radius: side * 0.09, y: side * 0.058)
                    .opacity(0.06 + 0.94 * rise)
                    .position(x: center.x - 116 * unit * settle, y: center.y + 20 * unit * (1 - rise))
            }
            .frame(width: w, height: h)
            .clipped()
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("МайрМаркет")
    }
}
