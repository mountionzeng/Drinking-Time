CREATE TABLE `mini_payment_checks` (
	`orderId` varchar(36) NOT NULL,
	`payerBox` varchar(256),
	`dueAt` timestamp(3),
	`attempts` int NOT NULL DEFAULT 0,
	`review` enum('refund','unconfirmed','invalid'),
	`refundFen` int,
	CONSTRAINT `mini_payment_checks_orderId` PRIMARY KEY(`orderId`)
);
--> statement-breakpoint
ALTER TABLE `mini_payment_checks` ADD CONSTRAINT `mini_payment_checks_orderId_compute_payment_orders_orderId_fk` FOREIGN KEY (`orderId`) REFERENCES `compute_payment_orders`(`orderId`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mini_payment_due_idx` ON `mini_payment_checks` (`dueAt`);