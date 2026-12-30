/**
 * The sampler the route shares among every reader, wired to this server's gateway.
 * @module
 */
import { gatewayLocator } from '../gateway-locator.js';
import { createSampler } from './sampler.js';
let shared = null;
/** The sampler the route shares among every reader. */
export function getSharedSampler() {
    shared ??= createSampler({ gatewayLocator });
    return shared;
}
/** Stop and forget the shared sampler (tests, shutdown). */
export function resetSharedSampler() {
    shared?.stop();
    shared = null;
}
