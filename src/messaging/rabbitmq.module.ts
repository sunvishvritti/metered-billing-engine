import { Global, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';

export const RABBITMQ_PUBLISHER = Symbol('RABBITMQ_PUBLISHER');

/**
 * Keeps one long-lived AMQP connection + channel per app instance.
 * Declares the exchange, main queue, and DLQ once at boot (idempotent).
 */
@Global()
@Module({
  providers: [
    {
      provide: RABBITMQ_PUBLISHER,
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const url = config.get<string>('RABBITMQ_URL')!;
        const exchange = config.get<string>('RABBITMQ_EXCHANGE')!;
        const queue = config.get<string>('RABBITMQ_QUEUE')!;
        const dlq = config.get<string>('RABBITMQ_DLQ')!;

        const conn = await amqplib.connect(url);
        const channel = await conn.createChannel();

        // DLQ first — the main queue references it.
        await channel.assertExchange(`${exchange}.dlx`, 'direct', { durable: true });
        await channel.assertQueue(dlq, { durable: true });
        await channel.bindQueue(dlq, `${exchange}.dlx`, 'dead');

        // Main exchange + queue.
        await channel.assertExchange(exchange, 'topic', { durable: true });
        await channel.assertQueue(queue, {
          durable: true,
          arguments: {
            'x-dead-letter-exchange': `${exchange}.dlx`,
            'x-dead-letter-routing-key': 'dead',
          },
        });
        await channel.bindQueue(queue, exchange, 'usage.event');

        return { conn, channel, exchange };
      },
    },
  ],
  exports: [RABBITMQ_PUBLISHER],
})
export class RabbitMQModule implements OnModuleInit, OnModuleDestroy {
  onModuleInit() {}
  async onModuleDestroy() {
    /* connections close via container shutdown; no extra work */
  }
}
