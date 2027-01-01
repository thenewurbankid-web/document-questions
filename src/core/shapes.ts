export interface Shape { readonly points: ReadonlyArray<readonly [number, number]>; readonly area: number }
/** Finds closed outlines in a drawing with OpenCV: ink is separated from paper, small gaps in lines are closed, and each enclosed patch of paper becomes a shape. */
export const findShapes = (cv: any, img: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }, gap = 1): Array<Shape> => {
  const trash: Array<any> = [], keep = <T>(m: T) => (trash.push(m), m)
  try {
    const src = keep(cv.matFromImageData(img)), big = keep(new cv.Mat()), grey = keep(new cv.Mat()), ink = keep(new cv.Mat())
    const k = Math.max(1, Math.min(3, Math.round(2400 / Math.max(img.width, img.height))))
    cv.resize(src, big, new cv.Size(0, 0), k, k, cv.INTER_CUBIC); cv.cvtColor(big, grey, cv.COLOR_RGBA2GRAY)
    cv.adaptiveThreshold(grey, ink, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 15 * k + (k % 2 ? 0 : 1), 9)
    const size = 2 * gap * k + 1, el = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(size, size)))
    cv.morphologyEx(ink, ink, cv.MORPH_CLOSE, el)
    const paper = keep(new cv.Mat()); cv.bitwise_not(ink, paper)
    const contours = keep(new cv.MatVector()), tree = keep(new cv.Mat())
    cv.findContours(paper, contours, tree, cv.RETR_CCOMP, cv.CHAIN_APPROX_SIMPLE)
    const out: Array<Shape> = [], total = paper.rows * paper.cols
    for (let i = 0; i < contours.size(); i++) {
      if (tree.intPtr(0, i)[3] !== -1) continue
      const c = contours.get(i), area = cv.contourArea(c), hull = new cv.Mat(), b = cv.boundingRect(c); cv.convexHull(c, hull)
      // An uneven patch that runs off the edge of the picture is usually what lies around the paper.
      const edge = b.x < 3 * k || b.y < 3 * k || b.x + b.width > paper.cols - 3 * k || b.y + b.height > paper.rows - 3 * k
      if (!(edge && area / (b.width * b.height) < 0.85) && area > total * 0.0004 && area < total * 0.2 && area / cv.contourArea(hull) > 0.72) {
        const poly = new cv.Mat(); cv.approxPolyDP(hull, poly, 0.03 * cv.arcLength(hull, true), true)
        const pts: Array<[number, number]> = []; for (let j = 0; j < poly.rows; j++) pts.push([poly.data32S[j * 2] / k, poly.data32S[j * 2 + 1] / k])
        if (pts.length >= 3 && pts.length <= 8) out.push({ points: pts, area: area / k / k })
        poly.delete()
      }
      c.delete(); hull.delete()
    }
    return out
  } finally { for (const m of trash) (m as any).delete() }
}
