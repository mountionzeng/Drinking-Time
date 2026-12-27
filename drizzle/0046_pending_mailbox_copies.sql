CREATE TABLE `pending_mailbox_copies` (
	`subjectHash` varchar(64) NOT NULL,
	`storyId` varchar(96) NOT NULL,
	CONSTRAINT `pending_mailbox_recipient` UNIQUE(`subjectHash`,`storyId`)
);
