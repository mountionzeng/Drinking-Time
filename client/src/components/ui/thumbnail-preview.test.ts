import { expect, it } from "vitest";
import { previewRect } from "./thumbnail-preview";

it.each([
  { left: 20, top: 500, aspect: 1, width: 956, height: 956 },
  { left: 1400, top: 20, aspect: 1, width: 956, height: 956 },
  { left: 720, top: 60, aspect: 2, width: 1446, height: 723 },
  { left: 720, top: 900, aspect: 2, width: 1446, height: 723 },
])("fits the full image into the largest clear area beside the thumbnail at ($left, $top)", ({left, top, aspect, width, height}) => {
  const anchor = {left, top, right:left+32, bottom:top+32, width:32, height:32};
  const rect = previewRect(anchor, aspect, 1470, 980)!;
  expect(rect).toMatchObject({width, height});
  expect(rect.left >= 12 && rect.top >= 12 && rect.left + width <= 1458 && rect.top + height <= 968).toBe(true);
  expect(rect.left >= anchor.right + 12 || rect.top >= anchor.bottom + 12 ||
    rect.left + width <= anchor.left - 12 || rect.top + height <= anchor.top - 12).toBe(true);
});
