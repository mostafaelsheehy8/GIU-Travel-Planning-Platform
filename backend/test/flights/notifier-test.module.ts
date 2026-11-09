import { Global, Module } from '@nestjs/common';
import { NOTIFIER, Notifier } from '../../src/integration/payment.ports';

/**
 * Test-only, outside src so it is not built. In the app, NOTIFIER comes from
 * Member 6's global IntegrationModule. Unit specs that compile FlightsModule on
 * its own import this instead. A spec that checks notifications replaces it
 * with .overrideProvider(NOTIFIER).useValue(fake).
 */
@Global()
@Module({
  providers: [
    {
      provide: NOTIFIER,
      useValue: { notify: async () => undefined } satisfies Notifier,
    },
  ],
  exports: [NOTIFIER],
})
export class NotifierTestModule {}
