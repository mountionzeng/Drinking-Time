# 拾光微信订单恢复与退款复核

2026-12-22 已部署 0045 和后端 bacecfce491c805d8ffe3a074388d11dd93ba4e5712ca1839fdd6b8eaf10103b。恢复开关已开启，公众新购关闭，未回填历史单。仅处理启用后签发的微信小程序订单。不会发起退款或调整已入账算力。正式接收新单前仍需补齐付款人标识处理和保留期限的隐私告知。

服务器备份目录为 /opt/Drinking-Time/backups/xpay-recovery-20261222-721fc790。恢复只用 verified.sql.gz、env.before、server.before，按 verified.sha256 校验。原始带日志文件已隔离，不可用于恢复。活动队列密钥仅在服务器当前配置中，回滚前另行安全保留。完整迁移源位于备份目录 candidate/drizzle。不要使用应用旧目录的不完整迁移集。

## 发布与回退

1. 依项目发布流程审批并核对 MySQL 8 及以上版本、备份、应用版本和库表基线。0045 只创建独立表和索引，先迁移再启动新代码。旧服务无需读取新表。
2. 通过服务端密钥管理配置 SHIGUANG_XPAY_RECOVERY_KEY，使用独立随机 32 字节密钥编码为 64 位十六进制。所有进程使用相同密钥，存在任务时不能直接替换或丢弃。不要复用微信支付密钥或将值写入日志。核对隐私告知与保留期限后，再启用 SHIGUANG_XPAY_RECOVERY=true。销售开关独立管理。
3. 先在隔离环境验证队列读写、重启续查和单次入账。监控进程日志中的 [xpay] recovery failed 和下方逾期数。若异常，先停新购，保留恢复进程及历史查单能力。必要时停恢复开关并重启，保留表和密钥，遗留任务需人工跟进，重新开启后到期任务继续。

## 行为与限制

新订单签名前保存加密的付款人标识，订单号与密文绑定。写入失败不返回签名。约 15 秒后首次检查，未完成时再等 45、120、420、1200 秒，此后每小时重查。单次领取有效 60 秒，中断后可重新领取。未付款或未确认的待支付单达到一天后转人工。已到账的订单每天复查，按订单创建时间计满 30 天且查单成功时结束；持续无法确认的已付款单满 31 天转人工。正常关闭、结束或转人工时清除队列中的付款人密文。停机、密钥异常和积压可能延长保留时间。

## 值班核对

仅由有权限的运营人员在受控的只读数据库会话执行。监控逾期、每日核对待复核单，按完整商户单号与微信账单匹配，不以尾号作为入账或退款依据。

```sql
SELECT COUNT(*) AS overdue FROM mini_payment_checks
WHERE dueAt < CURRENT_TIMESTAMP - INTERVAL 5 MINUTE;

SELECT REPLACE(c.orderId, '-', '') AS merchant_order, o.amountFen,
       o.status, c.review, c.refundFen, c.attempts, l.amountMinor
FROM mini_payment_checks c
JOIN compute_payment_orders o ON o.orderId = c.orderId
LEFT JOIN credit_ledger_entries l
  ON l.userId = o.userId AND l.idempotencyKey = CONCAT('purchase:', o.orderId)
WHERE c.review IS NOT NULL ORDER BY o.createdAt;
```

- refund 表示查单返回正退款额，原单金额、剩余金额和交易号匹配。需再查商户退款结果、累计退款额、既往处理记录和算力消耗。部分退款、已消费或平台争议须人工判断。记录工单和处理人，不能直接修改余额。
- invalid 表示交易信息不一致或订单异常，unconfirmed 表示逾期未确认。先核实平台订单、签名配置和钱包流水，禁止重复付款或盲目补发。复核标记保留，按订单号在工单中去重。
- 此表不覆盖启用前订单、已转人工后的再次退款和过期退款。仍需用微信正式交易及退款账单对账。没有退款回调、自动扣回或自动关闭人工工单。
