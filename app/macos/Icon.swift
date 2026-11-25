import AppKit

let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
let sizes = [16, 32, 128, 256, 512]

func color(_ red: CGFloat, _ green: CGFloat, _ blue: CGFloat) -> NSColor {
    NSColor(srgbRed: red, green: green, blue: blue, alpha: 1)
}

func draw(_ pixels: Int) -> Data? {
    guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
        bytesPerRow: 0, bitsPerPixel: 0),
        let context = NSGraphicsContext(bitmapImageRep: bitmap) else { return nil }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    let transform = AffineTransform(scale: CGFloat(pixels) / 1024)
    (transform as NSAffineTransform).concat()

    let tile = NSBezierPath(roundedRect: NSRect(x: 79, y: 79, width: 866, height: 866), xRadius: 194, yRadius: 194)
    NSGradient(starting: color(0.43, 0.32, 0.85), ending: color(0.13, 0.10, 0.33))?.draw(in: tile, angle: -62)

    let rings = [(CGFloat(432), CGFloat(54), CGFloat(0.36)), (CGFloat(245), CGFloat(52), CGFloat(0.52))]
    for (diameter, width, opacity) in rings {
        let circle = NSBezierPath(ovalIn: NSRect(x: 455 - diameter / 2, y: 450 - diameter / 2,
                                                  width: diameter, height: diameter))
        color(0.79, 0.73, 1).withAlphaComponent(opacity).setStroke()
        circle.lineWidth = width
        circle.stroke()
    }

    let arrow = NSBezierPath()
    arrow.move(to: NSPoint(x: 455, y: 450))
    arrow.line(to: NSPoint(x: 712, y: 707))
    arrow.move(to: NSPoint(x: 535, y: 707))
    arrow.line(to: NSPoint(x: 712, y: 707))
    arrow.line(to: NSPoint(x: 712, y: 530))
    color(0.98, 0.96, 1).setStroke()
    arrow.lineWidth = 84
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    arrow.stroke()

    NSGraphicsContext.restoreGraphicsState()
    return bitmap.representation(using: .png, properties: [:])
}

for size in sizes {
    for scale in [1, 2] {
        let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
        guard let image = draw(size * scale) else { throw CocoaError(.fileWriteUnknown) }
        try image.write(to: directory.appendingPathComponent(name))
    }
}
