import { DynamicModule } from '@nestjs/common';
import {
  PROVIDER_DIRECTORY,
  ProviderDirectory,
} from '../../src/integration/integration.ports';
import {
  NOTIFIER,
  Notifier,
  REFUNDS,
  Refunds,
} from '../../src/integration/payment.ports';
import { ProviderStatusService } from '../../src/integration/provider-status.service';

/**
 * Test-only, kept outside src so it is not built (same rule as
 * test/flights/fixtures.ts). Imported by the hotel-bookings specs.
 * Stands in for the global IntegrationModule, with the given fakes for Member
 * 1's provider directory and Member 6's notifier and refunds. REFUNDS is
 * always registered in the real app, so a default fake is used when a test
 * does not need its own (it creates no refunds and finds none).
 */
const noRefunds: Refunds = {
  issueRefund: async () => null,
  findForBooking: async () => null,
};

export function fakeIntegrationModule(fakes: {
  providers: ProviderDirectory;
  notifier: Notifier;
  refunds?: Refunds;
}): DynamicModule {
  const providers = [
    ProviderStatusService,
    { provide: PROVIDER_DIRECTORY, useValue: fakes.providers },
    { provide: NOTIFIER, useValue: fakes.notifier },
    { provide: REFUNDS, useValue: fakes.refunds ?? noRefunds },
  ];
  return {
    module: class FakeIntegrationModule {},
    global: true,
    providers,
    exports: [ProviderStatusService, NOTIFIER, REFUNDS],
  };
}
