import { Module } from '@nestjs/common';
import { BatchConsumerService } from './batch-consumer.service.js';
import { EventPublisher } from './event-publisher.service.js';
import { RabbitMQModule } from './rabbitmq.module.js';

@Module({
  imports: [RabbitMQModule],
  providers: [EventPublisher, BatchConsumerService],
  exports: [EventPublisher],
})
export class MessagingModule {}
