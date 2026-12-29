// @ts-nocheck
// @ts-nocheck
import { makeSecretProviderDefinitionRegistry } from "@/vendor/t3code-app/packages/secret-provider-core/src/shared/definition";
import * as OnePassword from "@/vendor/t3code-app/packages/secret-provider-onepassword/src/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
