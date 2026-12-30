const DEFAULT_MAX_QUEUE_MESSAGES = 64;
const DEFAULT_MAX_QUEUE_BYTES = 256 * 1024;
const DEFAULT_WRITE_TIMEOUT_MS = 5_000;
function messageBytes(message) {
    return Buffer.byteLength(message.event ?? '') +
        Buffer.byteLength(message.id ?? '') +
        Buffer.byteLength(String(message.retry ?? '')) +
        Buffer.byteLength(message.data);
}
export class BoundedSSEWriter {
    stream;
    label;
    maxQueueMessages;
    maxQueueBytes;
    writeTimeoutMs;
    onDisconnect;
    logger;
    queue = [];
    queuedBytes = 0;
    writing = false;
    closed = false;
    constructor(stream, options) {
        this.stream = stream;
        this.label = options.label;
        this.maxQueueMessages = options.maxQueueMessages ?? DEFAULT_MAX_QUEUE_MESSAGES;
        this.maxQueueBytes = options.maxQueueBytes ?? DEFAULT_MAX_QUEUE_BYTES;
        this.writeTimeoutMs = options.writeTimeoutMs ?? DEFAULT_WRITE_TIMEOUT_MS;
        this.onDisconnect = options.onDisconnect;
        this.logger = options.logger ?? console;
    }
    enqueue(message) {
        if (this.closed)
            return false;
        const bytes = messageBytes(message);
        if (this.queue.length >= this.maxQueueMessages || this.queuedBytes + bytes > this.maxQueueBytes) {
            this.disconnect('queue overflow');
            return false;
        }
        this.queue.push({ message, bytes });
        this.queuedBytes += bytes;
        void this.drain();
        return true;
    }
    close() {
        this.closed = true;
        this.queue = [];
        this.queuedBytes = 0;
    }
    stats() {
        return {
            queuedMessages: this.queue.length,
            queuedBytes: this.queuedBytes,
            closed: this.closed,
        };
    }
    async drain() {
        if (this.writing || this.closed)
            return;
        this.writing = true;
        try {
            while (!this.closed && this.queue.length > 0) {
                const next = this.queue.shift();
                this.queuedBytes -= next.bytes;
                await this.writeWithTimeout(next.message);
            }
        }
        catch (err) {
            this.disconnect(err instanceof Error ? err.message : String(err));
        }
        finally {
            this.writing = false;
        }
    }
    async writeWithTimeout(message) {
        let timeout = null;
        try {
            await Promise.race([
                this.stream.writeSSE(message),
                new Promise((_, reject) => {
                    timeout = setTimeout(() => reject(new Error('write timeout')), this.writeTimeoutMs);
                }),
            ]);
        }
        finally {
            if (timeout)
                clearTimeout(timeout);
        }
    }
    disconnect(reason) {
        if (this.closed)
            return;
        this.closed = true;
        this.queue = [];
        this.queuedBytes = 0;
        this.logger.warn(`[sse] closing ${this.label}: ${reason}`);
        this.stream.abort?.();
        this.onDisconnect?.(reason);
    }
}
