import { WebSocket } from 'ws';
const DEFAULT_MAX_BUFFERED_BYTES = 2 * 1024 * 1024;
const DEFAULT_RESUME_BUFFERED_BYTES = 512 * 1024;
const DEFAULT_MAX_QUEUE_MESSAGES = 128;
const DEFAULT_MAX_QUEUE_BYTES = 1024 * 1024;
const DEFAULT_CLOSE_CODE = 1013;
const DEFAULT_CLOSE_REASON = 'Peer backlog exceeded';
const RETRY_DRAIN_MS = 100;
function frameBytes(data) {
    return typeof data === 'string' ? Buffer.byteLength(data) : data.length;
}
export class BoundedWebSocketSender {
    socket;
    label;
    maxBufferedBytes;
    resumeBufferedBytes;
    maxQueueMessages;
    maxQueueBytes;
    closeCode;
    closeReason;
    onOverflow;
    logger;
    queue = [];
    queuedBytes = 0;
    closed = false;
    retryTimer = null;
    constructor(socket, options) {
        this.socket = socket;
        this.label = options.label;
        this.maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
        this.resumeBufferedBytes = options.resumeBufferedBytes ?? DEFAULT_RESUME_BUFFERED_BYTES;
        this.maxQueueMessages = options.maxQueueMessages ?? DEFAULT_MAX_QUEUE_MESSAGES;
        this.maxQueueBytes = options.maxQueueBytes ?? DEFAULT_MAX_QUEUE_BYTES;
        this.closeCode = options.closeCode ?? DEFAULT_CLOSE_CODE;
        this.closeReason = options.closeReason ?? DEFAULT_CLOSE_REASON;
        this.onOverflow = options.onOverflow;
        this.logger = options.logger ?? console;
    }
    send(data, isBinary, compress = true) {
        if (this.closed || this.socket.readyState !== WebSocket.OPEN)
            return false;
        // ws uses the explicit binary flag for the opcode. Keep text as UTF-8 bytes
        // rather than decoding large history frames only to encode them again.
        const frame = {
            data,
            isBinary,
            compress,
            bytes: frameBytes(data),
        };
        // Progress guarantee: an idle peer always gets the next frame, even one larger
        // than maxBufferedBytes (chat.history with images, attachments). That send lifts
        // bufferedAmount past the cap, so later frames take the bounded queue and a slow
        // peer holds at most maxBufferedBytes + one frame + maxQueueBytes. The per-frame
        // ceiling is the receiving socket's ws maxPayload, which already buffered it.
        if (this.queue.length > 0 || this.socket.bufferedAmount > this.maxBufferedBytes) {
            return this.enqueue(frame);
        }
        this.sendNow(frame);
        return true;
    }
    drain() {
        if (this.closed)
            return;
        this.clearRetryTimer();
        while (this.queue.length > 0 &&
            this.socket.readyState === WebSocket.OPEN &&
            this.socket.bufferedAmount <= this.resumeBufferedBytes) {
            const next = this.queue.shift();
            this.queuedBytes -= next.bytes;
            this.sendNow(next);
        }
        if (this.queue.length > 0)
            this.scheduleDrain();
    }
    dispose() {
        this.closed = true;
        this.queue = [];
        this.queuedBytes = 0;
        this.clearRetryTimer();
    }
    stats() {
        return {
            queuedMessages: this.queue.length,
            queuedBytes: this.queuedBytes,
            closed: this.closed,
        };
    }
    enqueue(frame) {
        if (this.queue.length >= this.maxQueueMessages ||
            this.queuedBytes + frame.bytes > this.maxQueueBytes) {
            this.closeForOverflow();
            return false;
        }
        this.queue.push(frame);
        this.queuedBytes += frame.bytes;
        this.scheduleDrain();
        return true;
    }
    sendNow(frame) {
        try {
            this.socket.send(frame.data, { binary: frame.isBinary, compress: frame.compress }, (err) => {
                if (err) {
                    this.closeForSendError(err);
                    return;
                }
                this.drain();
            });
        }
        catch (err) {
            this.closeForSendError(err);
        }
    }
    /** Transport-level send failure. Distinct from queue overflow — does NOT
     *  fire `onOverflow` and closes with a generic code, not 1013. */
    closeForSendError(err) {
        if (this.closed)
            return;
        this.closed = true;
        this.clearRetryTimer();
        this.queue = [];
        this.queuedBytes = 0;
        this.logger.warn(`[backpressure] send failed for ${this.label}: ${err instanceof Error ? err.message : String(err)}`);
        if (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING) {
            this.socket.close();
        }
    }
    scheduleDrain() {
        if (this.retryTimer || this.closed)
            return;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.drain();
        }, RETRY_DRAIN_MS);
    }
    closeForOverflow(detail) {
        if (this.closed)
            return;
        this.closed = true;
        this.clearRetryTimer();
        this.queue = [];
        this.queuedBytes = 0;
        this.logger.warn(`[backpressure] closing ${this.label}: ${detail || this.closeReason}`);
        this.onOverflow?.();
        if (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING) {
            this.socket.close(this.closeCode, this.closeReason);
        }
    }
    clearRetryTimer() {
        if (!this.retryTimer)
            return;
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
    }
}
