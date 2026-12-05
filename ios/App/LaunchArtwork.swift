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
            let pull = phase(-0.23, 1.51)
            let lock = phase(1.12, 1.93)
            let light = phase(-0.2, 1.85)
            let center = CGPoint(x: w * 0.5, y: h * 0.49)
            let markWidth = unit * (72 + 30 * (1 - lock)) * exp(2.58 * (1 - pull))
            ZStack {
                LinearGradient(colors: [Color(hex: "06194E"), Color(hex: "0736A7"), Color(hex: "234EDD")],
                               startPoint: .topLeading, endPoint: .bottomTrailing)
                RadialGradient(colors: [Color(hex: "347AFF").opacity(0.76), .clear],
                               center: UnitPoint(x: 0.18 + 0.62 * light, y: 0.4),
                               startRadius: 0, endRadius: w * 1.1)
                Text("MayrMarket")
                    .font(.system(size: 38 * unit, weight: .bold, design: .rounded))
                    .tracking(-1.8 * unit).foregroundStyle(.white)
                    .fixedSize()
                    .mask(alignment: .leading) {
                        GeometryReader { g in
                            Rectangle().frame(width: g.size.width * lock)
                        }
                    }
                    .offset(y: (1 - lock) * 7 * unit)
                    .position(x: center.x + 42 * unit, y: center.y + 1 * unit)
                FoldedMark(light: light)
                    .frame(width: markWidth, height: markWidth * 0.86)
                    .rotationEffect(.degrees(-27 * Double(1 - pull)))
                    .position(x: center.x + w * 0.31 * (1 - pull) - 97 * unit * lock,
                              y: center.y + h * 0.13 * (1 - pull))
            }
            .frame(width: w, height: h)
            .clipped()
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("MayrMarket")
    }
}

private struct FoldedMark: View {
    let light: CGFloat

    var body: some View {
        Canvas { context, size in
            context.scaleBy(x: size.width / 100, y: size.height / 86)
            var silhouette = Path()
            silhouette.move(to: CGPoint(x: 0, y: 67))
            silhouette.addLine(to: CGPoint(x: 0, y: 19))
            silhouette.addCurve(to: CGPoint(x: 31, y: 7), control1: CGPoint(x: 0, y: -1), control2: CGPoint(x: 18, y: -7))
            silhouette.addCurve(to: CGPoint(x: 49, y: 25), control1: CGPoint(x: 39, y: 15), control2: CGPoint(x: 43, y: 25))
            silhouette.addCurve(to: CGPoint(x: 68, y: 9), control1: CGPoint(x: 54, y: 25), control2: CGPoint(x: 62, y: 14))
            silhouette.addCurve(to: CGPoint(x: 100, y: 20), control1: CGPoint(x: 83, y: -8), control2: CGPoint(x: 100, y: 0))
            silhouette.addLine(to: CGPoint(x: 100, y: 68))
            silhouette.addCurve(to: CGPoint(x: 68, y: 69), control1: CGPoint(x: 100, y: 91), control2: CGPoint(x: 69, y: 93))
            silhouette.addQuadCurve(to: CGPoint(x: 81, y: 29), control: CGPoint(x: 68, y: 58))
            silhouette.addQuadCurve(to: CGPoint(x: 50, y: 57), control: CGPoint(x: 62, y: 60))
            silhouette.addQuadCurve(to: CGPoint(x: 31, y: 44), control: CGPoint(x: 44, y: 57))
            silhouette.addLine(to: CGPoint(x: 31, y: 68))
            silhouette.addCurve(to: CGPoint(x: 0, y: 67), control1: CGPoint(x: 31, y: 91), control2: CGPoint(x: 0, y: 93))
            silhouette.closeSubpath()
            context.clip(to: silhouette)
            func metal(_ shape: Path, _ colors: [String], _ from: CGPoint, _ to: CGPoint) {
                context.fill(shape, with: .linearGradient(Gradient(colors: colors.map { Color(hex: $0) }), startPoint: from, endPoint: to))
            }
            metal(silhouette, ["F9F8F2", "E7EBFF", "A3B5E7", "FDFBF5"], CGPoint(x: 8, y: 12), CGPoint(x: 85, y: 82))
            var face = Path()
            face.move(to: CGPoint(x: 0, y: 64))
            face.addCurve(to: CGPoint(x: 28, y: 37), control1: CGPoint(x: 1, y: 45), control2: CGPoint(x: 14, y: 31))
            face.addCurve(to: CGPoint(x: 51, y: 56), control1: CGPoint(x: 36, y: 40), control2: CGPoint(x: 42, y: 56))
            face.addQuadCurve(to: CGPoint(x: 83, y: 25), control: CGPoint(x: 65, y: 59))
            face.addLine(to: CGPoint(x: 55, y: 39))
            face.addQuadCurve(to: CGPoint(x: 37, y: 20), control: CGPoint(x: 48, y: 39))
            face.addLine(to: CGPoint(x: 12, y: -12))
            face.addLine(to: CGPoint(x: -8, y: -9))
            face.closeSubpath()
            metal(face, ["FEFDF8", "DDE5F9", "ABBDE7", "FFFFFF"], CGPoint(x: 15, y: 11), CGPoint(x: 71, y: 52))
            var foot = Path()
            foot.move(to: CGPoint(x: 0, y: 65))
            foot.addQuadCurve(to: CGPoint(x: 31, y: 39), control: CGPoint(x: 5, y: 28))
            foot.addLine(to: CGPoint(x: 32, y: 90))
            foot.addLine(to: CGPoint(x: 0, y: 90))
            foot.closeSubpath()
            metal(foot, ["546EBC", "BCCBF0", "FBFAF6"], CGPoint(x: 17, y: 36), CGPoint(x: 12, y: 78))
            let x = -55 + 210 * light
            context.fill(silhouette, with: .linearGradient(Gradient(colors: [.clear, .white.opacity(0.48), .clear]),
                         startPoint: CGPoint(x: x - 24, y: 27), endPoint: CGPoint(x: x + 18, y: 13)))
        }
    }
}
