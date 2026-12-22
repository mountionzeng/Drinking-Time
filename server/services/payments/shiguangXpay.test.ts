import { createHash, createHmac } from "node:crypto";
import { vi, expect, it, beforeEach, afterEach } from "vitest";
import { miniPayment, miniRequest } from "./shiguangXpay";
import { createComputePaymentOrder, miniOrders, settleComputePayment } from "../../repositories/computePayments";

vi.mock("../../repositories/computePayments", () => ({
  createComputePaymentOrder: vi.fn(), miniOrders: vi.fn(), settleComputePayment: vi.fn(),
}));
const openid = "payer";
const appid = "wx86ae3e9d507ce52d";
const sha = (s:string) => createHash("sha256").update(s).digest("hex");
const subject = "shiguang:" + sha(appid + ":" + openid);
const merchantId = sha(JSON.stringify([appid,"123",openid]));
const orderId = "abcd1234-1234-4234-8234-123456789012";
const order_id = orderId.replaceAll("-", "");
const order = { orderId, merchantId, amountFen: 1000, creditMinor: 5000000 };
const create = { op: "create" as const, units: 10, code: "login", openid };
const check = { op: "check" as const, orderId, openid };
const paid = { order_id, wx_order_id: "wx123", status: 2, env_type: 1, order_type: 0,
  order_fee: 1000, paid_fee: 1000, left_fee: 1000, paid_time: 1800000000 };
let receipt: object;
let deliveryError = 0;
const network = vi.fn(async (url: string, _options?: RequestInit) => Response.json(
  url.includes("jscode2session") ? { openid, session_key: "session" } :
  url.includes("stable_token") ? { access_token: "token", expires_in: 7200 } :
  url.includes("query_order") ? { errcode: 0, order: receipt } : { errcode: deliveryError }
));
beforeEach(() => {
  vi.stubEnv("SHIGUANG_XPAY_RECOVERY", undefined);
  vi.stubEnv("SHIGUANG_XPAY_TRIAL",undefined);
  vi.stubEnv("SHIGUANG_XPAY_ENABLED","true");
  vi.stubEnv("SHIGUANG_XPAY_OFFER_ID","123");
  vi.stubEnv("SHIGUANG_XPAY_PRODUCT_ID","compute");
  vi.stubEnv("SHIGUANG_XPAY_APP_SECRET","secret");
  vi.stubEnv("SHIGUANG_XPAY_APP_KEY","key");
  vi.stubGlobal("fetch",network);
  vi.mocked(createComputePaymentOrder).mockResolvedValue(order as never);
  vi.mocked(miniOrders).mockResolvedValue([order] as never);
  receipt = paid;
  deliveryError = 0;
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("withholds checkout if the durable schedule cannot be saved", async () => {
  vi.stubEnv("SHIGUANG_XPAY_RECOVERY","true");
  vi.stubEnv("SHIGUANG_XPAY_RECOVERY_KEY","");
  expect(await miniPayment(5, subject, create)).toEqual({status:"unavailable"});
});

it.each([1, 500, 1000])("flags a verified refund of %i fen without delivery or wallet writes",async refund_fee=>{
  vi.mocked(miniOrders).mockResolvedValue([{...order,status:"paid",providerTransactionId:"wx123"}] as never);
  receipt={...paid,status:4,refund_fee,left_fee:1000-refund_fee};
  expect(await miniPayment(5,subject,check)).toEqual({status:"refund_review",refundFen:refund_fee});
  expect(settleComputePayment).not.toHaveBeenCalled();
  expect(network.mock.calls.some(([url])=>url.includes("notify_provide_goods"))).toBe(false);
});

it.each([{env_type:2},{wx_order_id:"wrong"},{refund_fee:1001},{left_fee:0},{paid_fee:500}])("rejects inconsistent refund %j",async change=>{
  vi.mocked(miniOrders).mockResolvedValue([{...order,status:"paid",providerTransactionId:"wx123"}] as never);
  receipt={...paid,status:4,refund_fee:500,left_fee:500,...change};
  expect(await miniPayment(5,subject,check)).toEqual({status:"invalid"});
  expect(settleComputePayment).not.toHaveBeenCalled();
});
it("restricts the trial to one payer, one yuan and one reusable order until expiry",async()=>{
  vi.stubEnv("SHIGUANG_XPAY_ENABLED","false");
  const trial = {subject, until:Date.now()+60000, requestId:orderId};
  vi.stubEnv("SHIGUANG_XPAY_TRIAL",JSON.stringify(trial));
  const one = {...create,units:1};
  const other = "shiguang:"+sha(appid+":other");
  expect(await miniPayment(6,other,{...one,openid:"other"})).toEqual({status:"disabled"});
  expect(await miniPayment(6,other,{op:"list",openid:"other"})).toMatchObject({enabled:false});
  expect(await miniPayment(5,subject,create)).toEqual({status:"disabled"});
  expect(network).not.toHaveBeenCalled();
  expect(await miniPayment(5,subject,{op:"list",openid})).toMatchObject({enabled:true});
  for(let i=0;i<2;i++) expect(await miniPayment(5,subject,one)).toMatchObject({status:"created"});
  expect(vi.mocked(createComputePaymentOrder).mock.calls.map(([o])=>[o.requestId,o.amountFen])).toEqual([[orderId,100],[orderId,100]]);
  vi.mocked(createComputePaymentOrder).mockResolvedValueOnce({...order,status:"paid"} as never);
  expect(await miniPayment(5,subject,one)).toMatchObject({status:"paid"});
  for(const value of ["bad",JSON.stringify({...trial,until:Date.now()-1})]){
    vi.stubEnv("SHIGUANG_XPAY_TRIAL",value);
    expect(await miniPayment(5,subject,one)).toEqual({status:"disabled"});
    expect(await miniPayment(5,subject,check)).toEqual({status:"paid"});
  }
});
it("signs the exact payload for 10 units and never returns the session key", async () => {
  const result = await miniPayment(5,subject,create);
  expect(createComputePaymentOrder).toHaveBeenCalledWith(expect.objectContaining({
    userId:5, merchantId, channel:"wechat", amountFen:1000, creditMinor:5000000,
  }));
  if (!("signData" in result) || !result.signData) throw Error();
  expect(JSON.parse(result.signData)).toMatchObject({ buyQuantity:10, goodsPrice:100, outTradeNo:order_id });
  expect(result.paySig).toBe(createHmac("sha256","key").update("requestVirtualPayment&"+result.signData).digest("hex"));
  expect(JSON.stringify(result)).not.toContain("session");
});
it("rejects forged fields, bad units, mismatched payer and disabled sales",async () => {
  for (const units of [0,1.5,10001]) expect(miniRequest.safeParse({...create,units}).success).toBe(false);
  expect(miniRequest.safeParse({...check,paid:true}).success).toBe(false);
  await miniPayment(5,subject,{...create,openid:"attacker"});
  vi.stubEnv("SHIGUANG_XPAY_ENABLED","false");
  await miniPayment(5,subject,create);
  expect(network).not.toHaveBeenCalled();
  expect(createComputePaymentOrder).not.toHaveBeenCalled();
});
it.each([{env_type:2},{order_id:"other"},{status:1},{status:6},{order_type:1},{paid_fee:1},{left_fee:0},{refund_fee:1}])("denies unsafe receipt %j",async change=>{
  receipt = {...paid,...change};
  await miniPayment(5,subject,check);
  expect(settleComputePayment).not.toHaveBeenCalled();
});
it("checks ownership and settles before delivery even when new sales paused",async()=>{
  vi.stubEnv("SHIGUANG_XPAY_ENABLED","false");
  expect(await miniPayment(5,subject,check)).toEqual({status:"paid"});
  expect(miniOrders).toHaveBeenCalledWith(5,merchantId,orderId);
  expect(settleComputePayment).toHaveBeenCalledWith(expect.objectContaining({orderId,amountFen:1000,providerTransactionId:"wx123"}));
  const calls = network.mock.calls.filter(([url])=>url.includes("/xpay/"));
  expect(calls.map(([url])=>new URL(url).pathname)).toEqual(["/xpay/query_order","/xpay/notify_provide_goods"]);
  for (const [raw,options] of calls) {
    const url = new URL(raw);
    const body = String(options?.body);
    expect(JSON.parse(body)).toEqual(url.pathname.endsWith("query_order") ? {openid,env:0,order_id} : {env:0,order_id});
    expect(url.searchParams.get("pay_sig")).toBe(createHmac("sha256","key").update(url.pathname+"&"+body).digest("hex"));
  }
});
it("retries failed delivery for the same one-yuan order and stops once delivered",async()=>{
  const single = {...order,amountFen:100,creditMinor:500000};
  vi.mocked(createComputePaymentOrder).mockResolvedValueOnce(single as never);
  vi.mocked(miniOrders).mockResolvedValue([single] as never);
  await miniPayment(5,subject,{...create,units:1});
  expect(createComputePaymentOrder).toHaveBeenCalledWith(expect.objectContaining({amountFen:100,creditMinor:500000}));
  receipt = {...paid,order_fee:100,paid_fee:100,left_fee:100};
  deliveryError = 268490002;
  expect(await miniPayment(5,subject,check)).toEqual({status:"retry_ack"});
  deliveryError = 0;
  expect(await miniPayment(5,subject,check)).toEqual({status:"paid"});
  receipt = {...receipt,status:4};
  expect(await miniPayment(5,subject,check)).toEqual({status:"paid"});
  expect(network.mock.calls.filter(([url])=>url.includes("notify_provide_goods"))).toHaveLength(2);
  expect(createComputePaymentOrder).toHaveBeenCalledTimes(1);
});
it("does not acknowledge a failed credit transaction",async()=>{
  vi.mocked(settleComputePayment).mockRejectedValueOnce(Error());
  await miniPayment(5,subject,check);
  expect(network.mock.calls.some(([url])=>url.includes("notify_provide_goods"))).toBe(false);
});
