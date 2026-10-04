import Foundation
import CoreGraphics
import CoreText
import ImageIO

// Original vector artwork. Run with `xcrun swift scripts/generate-branding.swift`.
let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let native = root.appendingPathComponent("apps/mobile/assets")
let store = root.appendingPathComponent("store/google-play")
try FileManager.default.createDirectory(at: native, withIntermediateDirectories: true)
try FileManager.default.createDirectory(at: store, withIntermediateDirectories: true)

func color(_ hex: UInt32) -> CGColor {
    CGColor(red: CGFloat((hex >> 16) & 255) / 255,
            green: CGFloat((hex >> 8) & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: 1)
}
let background = color(0x10261c)
let mint = color(0x91edb8)
let ivory = color(0xf2f8ef)

func stroke(_ context: CGContext, _ points: [CGPoint], _ width: CGFloat, _ ink: CGColor) {
    context.setStrokeColor(ink)
    context.setLineWidth(width)
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.beginPath()
    context.addLines(between: points)
    context.strokePath()
}
func rounded(_ context: CGContext, _ rect: CGRect, _ radius: CGFloat, _ fill: CGColor) {
    context.setFillColor(fill)
    context.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
    context.fillPath()
}
func mark(_ context: CGContext, monochrome: Bool = false) {
    let primary = monochrome ? color(0xffffff) : mint
    let secondary = monochrome ? color(0xffffff) : ivory
    context.setLineWidth(32)
    context.setStrokeColor(monochrome ? color(0xffffff) : color(0x5f9c7a))
    context.addPath(CGPath(roundedRect: CGRect(x: 210, y: 252, width: 604, height: 520),
                           cornerWidth: 92, cornerHeight: 92, transform: nil))
    context.strokePath()
    stroke(context, [CGPoint(x: 306, y: 570), CGPoint(x: 438, y: 446), CGPoint(x: 306, y: 322)], 62, primary)
    stroke(context, [CGPoint(x: 530, y: 322), CGPoint(x: 690, y: 322)], 62, secondary)
    rounded(context, CGRect(x: 676, y: 650, width: 60, height: 60), 30, primary)
}
func text(_ context: CGContext, _ value: String, _ x: CGFloat, _ y: CGFloat,
          _ size: CGFloat, _ face: String, _ ink: CGColor) {
    let font = CTFontCreateWithName(face as CFString, size, nil)
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: value, attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): ink,
    ]))
    context.textPosition = CGPoint(x: x, y: y)
    CTLineDraw(line, context)
}
func image(_ width: Int, _ height: Int, _ path: URL, transparent: Bool = false,
           draw: (CGContext) -> Void) throws {
    let alpha = transparent ? CGImageAlphaInfo.premultipliedLast : CGImageAlphaInfo.noneSkipLast
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                  bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: alpha.rawValue) else { fatalError("Could not create image") }
    context.setAllowsAntialiasing(true)
    draw(context)
    guard let rendered = context.makeImage(),
          let output = CGImageDestinationCreateWithURL(path as CFURL, "public.png" as CFString, 1, nil) else {
        fatalError("Could not create PNG output")
    }
    CGImageDestinationAddImage(output, rendered, nil)
    guard CGImageDestinationFinalize(output) else { fatalError("PNG write failed") }
    print("\(path.path): \(width)x\(height)")
}

for (size, path) in [(1024, native.appendingPathComponent("icon.png")),
                     (512, store.appendingPathComponent("icon.png"))] {
    try image(size, size, path) { context in
        context.setFillColor(background)
        context.fill(CGRect(x: 0, y: 0, width: size, height: size))
        context.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)
        mark(context)
    }
}
try image(1024, 1024, native.appendingPathComponent("adaptive-foreground.png"), transparent: true) { context in
    // Keep the artwork inside Android's central adaptive-icon safe region.
    context.translateBy(x: 82, y: 82)
    context.scaleBy(x: 0.84, y: 0.84)
    mark(context)
}
try image(96, 96, native.appendingPathComponent("notification-icon.png"), transparent: true) { context in
    context.scaleBy(x: 96 / 1024, y: 96 / 1024)
    mark(context, monochrome: true)
}
try image(1024, 500, store.appendingPathComponent("feature-graphic.png")) { context in
    context.setFillColor(color(0x173e2b))
    context.fill(CGRect(x: 0, y: 0, width: 1024, height: 500))
    text(context, "AGENT RC", 64, 404, 23, "AvenirNext-DemiBold", mint)
    text(context, "Your desk.", 60, 289, 70, "AvenirNext-Bold", ivory)
    text(context, "Within reach.", 60, 207, 70, "AvenirNext-Bold", ivory)
    text(context, "Coding sessions, connected.", 64, 105, 23, "AvenirNext-Medium", color(0xc3dccb))
    for (x, y, opacity) in [(CGFloat(682), CGFloat(242), CGFloat(0.35)),
                             (CGFloat(718), CGFloat(196), CGFloat(0.65)),
                             (CGFloat(754), CGFloat(150), CGFloat(1))] {
        context.saveGState()
        context.setAlpha(opacity)
        rounded(context, CGRect(x: x, y: y, width: 180, height: 132), 24, color(0x254f38))
        rounded(context, CGRect(x: x + 24, y: y + 88, width: 16, height: 16), 8, mint)
        stroke(context, [CGPoint(x: x + 28, y: y + 67), CGPoint(x: x + 49, y: y + 48),
                         CGPoint(x: x + 28, y: y + 29)], 9, ivory)
        stroke(context, [CGPoint(x: x + 77, y: y + 30), CGPoint(x: x + 120, y: y + 30)], 9, mint)
        context.restoreGState()
    }
}
