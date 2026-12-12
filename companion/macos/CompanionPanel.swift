import AppKit

final class CompanionPanel: NSPanel {
    private(set) var preferredOrigin: NSPoint?
    private var lastPlacedOrigin: NSPoint?

    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }

    var wasMovedExternally: Bool {
        guard let lastPlacedOrigin else { return false }
        return frame.origin != lastPlacedOrigin
    }

    func place(at origin: NSPoint, clampedBy clamp: (NSPoint) -> NSPoint = { $0 }) {
        preferredOrigin = origin
        restorePosition(clampedBy: clamp)
    }

    func restorePosition(clampedBy clamp: (NSPoint) -> NSPoint) {
        guard let preferredOrigin else { return }
        // Screen changes may temporarily move the panel without changing its preferred origin.
        let origin = clamp(preferredOrigin)
        if frame.origin != origin { setFrameOrigin(origin) }
        lastPlacedOrigin = frame.origin
    }

    // AppKit otherwise clamps the entire 420×440 window to the visible screen,
    // including its transparent padding. CompanionDelegate clamps the actual
    // pet and control footprint before moving the panel instead.
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect {
        frameRect
    }
}
