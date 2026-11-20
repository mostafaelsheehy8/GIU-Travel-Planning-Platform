import { Global, Module } from '@nestjs/common';
import { NOTIFIER, Notifier } from '../../src/integration/payment.ports';
import { UploadsService } from '../../src/uploads/uploads.service';

/**
 * Test-only, outside src so it is not built. In the app, NOTIFIER and
 * UploadsService come from Member 6's global IntegrationModule. Unit specs
 * that compile FlightsModule on its own import this instead. NOTIFIER is a
 * no-op; UploadsService is Member 6's real service, as in the app. A spec
 * that checks notifications replaces it with
 * .overrideProvider(NOTIFIER).useValue(fake).
 */
@Global()
@Module({
  providers: [
    {
      provide: NOTIFIER,
      useValue: { notify: async () => undefined } satisfies Notifier,
    },
    UploadsService,
  ],
  exports: [NOTIFIER, UploadsService],
})
export class FlightsIntegrationTestModule {}
