import AppKit
import Foundation

let source = CommandLine.arguments[1]
let output = CommandLine.arguments[2]
guard let image = NSImage(contentsOfFile: source) else { fatalError("Cannot read icon: \(source)") }
try FileManager.default.createDirectory(atPath: output, withIntermediateDirectories: true)
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = size * scale
        let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
        let bounds = NSRect(x: 0, y: 0, width: CGFloat(pixels), height: CGFloat(pixels))
        NSGraphicsContext.current!.compositingOperation = .copy
        NSColor.clear.setFill()
        NSBezierPath(rect: bounds).fill()
        NSGraphicsContext.current!.compositingOperation = .sourceOver
        image.draw(in: bounds)
        NSGraphicsContext.restoreGraphicsState()
        guard let corner = rep.colorAt(x: 0, y: 0), corner.alphaComponent < 0.01 else {
            fatalError("Mac icon must preserve transparent rounded corners")
        }
        let suffix = scale == 2 ? "@2x" : ""
        try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(output)/icon_\(size)x\(size)\(suffix).png"))
    }
}
