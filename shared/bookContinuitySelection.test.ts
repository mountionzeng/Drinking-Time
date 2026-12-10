import { expect, it } from "vitest";
import { bookContinuitySelection } from "./bookContinuitySelection";

const original = {eligible:[7, 8, 9], inherited:[], suggestions:[9], adoptedStyleId:8,
  choice:(_id:number):boolean|undefined=>undefined, capacity:2};

it("gives the adopted artwork a style slot even when the original order had no style images", () => {
  expect(bookContinuitySelection({...original,suggestions:[]})).toEqual([8]);
  expect(bookContinuitySelection({...original,capacity:1})).toEqual([8]);
  expect(bookContinuitySelection({...original,inherited:[7],capacity:1})).toEqual([7]);
});

it("keeps original and manual choices ordered and honors removal, capacity and eligibility", () => {
  expect(bookContinuitySelection({...original,inherited:[7,8],suggestions:[8,9]})).toEqual([7,8]);
  expect(bookContinuitySelection({...original,inherited:[8],choice:id=>id===8 ? false : id===7 ? true : undefined})).toEqual([7,9]);
  expect(bookContinuitySelection({...original,eligible:[9],inherited:[7,8]})).toEqual([9]);
  expect(bookContinuitySelection({...original,capacity:0})).toEqual([]);
});
