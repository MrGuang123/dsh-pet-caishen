import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const interactiveWindowSkip = process.platform !== "darwin" ? "macOS required" :
  process.env.GITHUB_ACTIONS === "true" ? "requires an interactive WindowServer; verified separately on macOS" : false;

async function checkSwift(t, source, extraSources = []) {
  await mkdir("build", { recursive: true });
  const directory = await mkdtemp("build/geometry-test-");
  t.after(() => rm(directory, { recursive: true, force: true }));
  const main = join(directory, "main.swift");
  await writeFile(main, `import Foundation\nimport CoreGraphics\n${source}`);
  const binary = join(directory, "geometry-check");
  const compiled = spawnSync("xcrun", ["swiftc", "-module-cache-path", "build/.module-cache", "companion/macos/Geometry.swift", ...extraSources, main, "-o", binary], { encoding: "utf8" });
  assert.equal(compiled.status, 0, compiled.stderr);
  const result = spawnSync(binary, [], { encoding: "utf8" });
  if (result.status === 77) { t.skip("WindowServer or a display is unavailable"); return; }
  assert.equal(result.status, 0, result.stderr);
}

test("native drag permits transparent padding offscreen while keeping pet and toolbar reachable", { skip: process.platform !== "darwin" }, async t => {
  await checkSwift(t, `
let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
let right = CompanionGeometry.clampedX(2000, screen: screen, left: 108, right: 319)
precondition(right == 1113)
precondition(right + 319 == screen.maxX - 8)
precondition(right + 420 > screen.maxX)
let left = CompanionGeometry.clampedX(-2000, screen: screen, left: 108, right: 319)
precondition(left == -100)
precondition(left + 108 == screen.minX + 8)
let second = CGRect(x: -1920, y: 0, width: 1920, height: 1080)
precondition(CompanionGeometry.clampedX(-4000, screen: second, left: 108, right: 319) == -2020)
precondition(CompanionGeometry.clampedX(500, screen: screen, left: 108, right: 319) == 500)
`);
});

test("native vertical clamp uses visible content rather than the transparent viewport", { skip: process.platform !== "darwin" }, async t => {
  await checkSwift(t, `
let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
let height: CGFloat = 440, top: CGFloat = 198, bottom: CGFloat = 420
let upper = CompanionGeometry.clampedY(2000, screen: screen, height: height, top: top, bottom: bottom)
precondition(upper == 650)
precondition(upper + height - top == screen.maxY - 8)
precondition(upper + height > screen.maxY)
let lower = CompanionGeometry.clampedY(-2000, screen: screen, height: height, top: top, bottom: bottom)
precondition(lower == -12)
precondition(lower + height - bottom == screen.minY + 8)
precondition(CompanionGeometry.clampedY(200, screen: screen, height: height, top: top, bottom: bottom) == 200)
let upperScreen = CGRect(x: 0, y: 900, width: 1440, height: 900)
precondition(CompanionGeometry.clampedY(3000, screen: upperScreen, height: height, top: top, bottom: bottom) == 1550)
let small = CGRect(x: 0, y: -500, width: 800, height: 180)
precondition(CompanionGeometry.clampedY(0, screen: small, height: height, top: top, bottom: bottom).isFinite)
`);
});

test("AppKit preserves the content-clamped panel origin above and below the visible screen", { skip: interactiveWindowSkip }, async t => {
  await checkSwift(t, `
import AppKit
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard let screen = NSScreen.main else { exit(77) }
let bounds = screen.visibleFrame
let height: CGFloat = 440, top: CGFloat = 221, bottom: CGFloat = 420
let panel = CompanionPanel(contentRect: NSRect(x: bounds.midX - 210, y: bounds.midY - 220, width: 420, height: height), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
panel.isMovable = false
panel.orderFrontRegardless()
defer { panel.orderOut(nil) }
let upper = CompanionGeometry.clampedY(bounds.maxY + 1000, screen: bounds, height: height, top: top, bottom: bottom)
panel.setFrameOrigin(NSPoint(x: bounds.midX - 210, y: upper))
precondition(abs(panel.frame.minY - upper) < 0.01, "AppKit constrained the upper transparent area")
precondition(abs(panel.frame.maxY - top - (bounds.maxY - 8)) < 0.01)
precondition(panel.frame.maxY > bounds.maxY)
let lower = CompanionGeometry.clampedY(bounds.minY - 1000, screen: bounds, height: height, top: top, bottom: bottom)
panel.setFrameOrigin(NSPoint(x: bounds.midX - 210, y: lower))
precondition(abs(panel.frame.minY - lower) < 0.01, "AppKit constrained the lower transparent area")
precondition(abs(panel.frame.maxY - bottom - (bounds.minY + 8)) < 0.01)
`, ["companion/macos/CompanionPanel.swift"]);
});

test("AppKit restores the preferred pet origin after temporary screen and window changes", { skip: interactiveWindowSkip }, async t => {
  await checkSwift(t, `
import AppKit
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
guard let bounds = NSScreen.main?.visibleFrame else { exit(77) }
let narrower = CGRect(x: bounds.minX, y: bounds.minY, width: bounds.width - 160, height: bounds.height)
func clamp(_ origin: NSPoint, to screen: CGRect) -> NSPoint {
    NSPoint(x: CompanionGeometry.clampedX(origin.x, screen: screen, left: 108, right: 319), y: origin.y)
}
let center = NSPoint(x: bounds.midX - 210, y: bounds.midY - 220)
let rightEdge = clamp(NSPoint(x: bounds.maxX, y: center.y), to: bounds)
let panel = CompanionPanel(contentRect: NSRect(origin: center, size: NSSize(width: 420, height: 440)), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
panel.isMovable = false
panel.orderFrontRegardless()
defer { panel.orderOut(nil) }

panel.place(at: rightEdge)
panel.restorePosition { clamp($0, to: narrower) }
precondition(abs(panel.frame.minX - (rightEdge.x - 160)) < 0.01)
precondition(panel.preferredOrigin == rightEdge && !panel.wasMovedExternally)
panel.restorePosition { clamp($0, to: bounds) }
precondition(abs(panel.frame.minX - rightEdge.x) < 0.01)

panel.setFrameOrigin(center) // Simulate a frame change by AppKit after a wake notification.
precondition(panel.wasMovedExternally && panel.preferredOrigin == rightEdge)
panel.restorePosition { clamp($0, to: bounds) }
precondition(abs(panel.frame.minX - rightEdge.x) < 0.01 && !panel.wasMovedExternally)

panel.restorePosition { clamp($0, to: narrower) }
panel.place(at: center) // A deliberate move while using the fallback screen wins.
panel.restorePosition { clamp($0, to: bounds) }
precondition(panel.preferredOrigin == center && abs(panel.frame.minX - center.x) < 0.01)
`, ["companion/macos/CompanionPanel.swift"]);
});

test("native drag follows a fixed global mouse anchor without cumulative drift", { skip: process.platform !== "darwin" }, async t => {
  await checkSwift(t, `
var drag = CompanionDrag(id: 1, mouseStart: CGPoint(x: 700, y: 500), windowStart: CGPoint(x: 500, y: 300))
precondition(drag.origin(at: CGPoint(x: 702, y: 501)) == nil)
precondition(!drag.moved)
let cursor = CGPoint(x: 780, y: 540)
let expected = CGPoint(x: 580, y: 340)
for _ in 0..<10000 { precondition(drag.origin(at: cursor) == expected) }
precondition(drag.moved)
// Screen points use AppKit's upward-positive Y; there is no CSS Y inversion
// or backing-scale multiplication, including negative-coordinate screens.
precondition(drag.origin(at: CGPoint(x: -20, y: -40)) == CGPoint(x: -220, y: -240))
precondition(drag.origin(at: CGPoint(x: 700, y: 500)) == CGPoint(x: 500, y: 300))
let screen = CGRect(x: 0, y: 0, width: 1440, height: 900)
for _ in 0..<1000 {
    let point = drag.origin(at: CGPoint(x: 3000, y: 500))!
    precondition(CompanionGeometry.clampedX(point.x, screen: screen, left: 108, right: 319) == 1113)
}
precondition(drag.origin(at: cursor) == expected)
// A new press anchors to its own position, independent of the previous drag.
var next = CompanionDrag(id: 2, mouseStart: CGPoint(x: -1000, y: 700), windowStart: CGPoint(x: -1200, y: 400))
precondition(next.origin(at: CGPoint(x: -990, y: 680)) == CGPoint(x: -1190, y: 380))
`);
});
