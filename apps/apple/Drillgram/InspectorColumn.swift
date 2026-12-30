import SwiftUI
import UIKit

/// The inspector's column as SwiftUI has it at a launch (#105). UIKit keeps the split view's
/// columns in the scene's saved state and may bring the inspector's back at the next launch, empty,
/// while nothing is selected; until something is, the column UIKit brought back is taken down.
struct InspectorColumn: UIViewRepresentable {
  /// Whether the app shows the inspector.
  let shown: Bool

  func makeUIView(context: Context) -> Anchor { Anchor() }

  func updateUIView(_ view: Anchor, context: Context) {
    if shown { view.launching = false }
    view.mend()
  }

  /// Lies in the split view's own column: its way up the responder chain reaches the split view.
  final class Anchor: UIView {
    var launching = true

    override func didMoveToWindow() {
      super.didMoveToWindow()
      mend()
    }

    override func layoutSubviews() {
      super.layoutSubviews()
      mend()
    }

    func mend() {
      guard launching, window != nil, #available(iOS 26, *) else { return }
      var next: UIResponder? = self
      while let one = next, !(one is UISplitViewController) { next = one.next }
      guard let split = next as? UISplitViewController, split.isShowing(.inspector) else { return }
      split.hide(.inspector)
    }
  }
}
