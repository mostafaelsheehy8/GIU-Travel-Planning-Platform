import { DynamicModule } from '@nestjs/common';
import {
  PROVIDER_DIRECTORY,
  ProviderDirectory,
} from '../../integration/integration.ports';
import { NOTIFIER, Notifier } from '../../integration/payment.ports';
import { ProviderStatusService } from '../../integration/provider-status.service';

/**
 * Test data only, imported by this module's specs, never by application code.
 * Stands in for the global IntegrationModule, with the given fakes for Member
 * 1's provider directory and Member 6's notifier.
 */
export function fakeIntegrationModule(fakes: {
  providers: ProviderDirectory;
  notifier: Notifier;
}): DynamicModule {
  const providers = [
    ProviderStatusService,
    { provide: PROVIDER_DIRECTORY, useValue: fakes.providers },
    { provide: NOTIFIER, useValue: fakes.notifier },
  ];
  return {
    module: class FakeIntegrationModule {},
    global: true,
    providers,
    exports: [ProviderStatusService, NOTIFIER],
  };
}
