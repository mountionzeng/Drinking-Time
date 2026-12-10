import { bookImageText } from "../bookImageBlock";
import type { BookWritingStyle } from "../bookWritingStyle";

// The same illustration is placed in two sections. Its URL alone cannot identify the prose.
export const museumIllustration = {
  image: bookImageText("/api/images/a.png"),
  paragraph: "修复师在室内的长桌上托起一只青瓷碗。",
  otherParagraph: "信使在露天广场举起一面黄旗。",
  instruction: "让窗边的晨光柔和一些",
};

export function museumArticleBlocks(): (Omit<BookWritingStyle[number],"collapsed"> & {text:string})[] {
  const {image, paragraph, otherParagraph} = museumIllustration;
  return [
    {id:"square", format:"heading2", parentId:null, text:"广场"},
    {id:"outside", format:"text", parentId:"square", text:otherParagraph},
    {id:"other-image", format:"text", parentId:"square", text:image},
    {id:"room", format:"heading2", parentId:null, text:"修复室"},
    {id:"catalogue", format:"text", parentId:"room", text:"馆员在窗边给名册盖章。"},
    {id:"bowl", format:"text", parentId:"room", text:paragraph},
    {id:"tray", format:"text", parentId:"room", text:"托盘下压着灰色的绒布。"},
    {id:"brush", format:"text", parentId:"room", text:"细刷搁在桌角的笔架上。"},
    {id:"light", format:"text", parentId:"room", text:"窗纸透进清晨的光。"},
    {id:"i", format:"text", parentId:"room", text:image, pictureTextAnchor:{moduleId:"bowl",offset:3}},
  ];
}
