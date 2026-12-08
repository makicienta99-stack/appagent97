// Example 01: the core of netlify/functions/agent-chat — stream a Claude reply to the browser as
// small SSE events, with a strict propose_change tool and refusal fallback.
// Runnable offline: `node 01-agent-chat-stream.mjs` (the Anthropic API is replaced by a fake fetch
// that replays a recorded-shape SSE stream; the SDK itself is real).
import Anthropic from '@anthropic-ai/sdk';

export const PROPOSE_CHANGE = {
  name: 'propose_change',
  description: 'Propose file changes for the leader to review. Nothing is written until approved.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary', 'files'],
    properties: {
      summary: { type: 'string' },
      files: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['path', 'content'],
          properties: { path: { type: 'string' }, content: { type: 'string' } },
        },
      },
    },
  },
};

const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

export async function streamAgentReply({ client, system, messages, send }) {
  const stream = client.beta.messages.stream({   // beta namespace: required for betas + fallbacks
    model: 'claude-opus-5-5',
    max_tokens: 64000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium' },
    system,
    tools: [PROPOSE_CHANGE],
    messages,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  });
  stream.on('text', (delta) => send(sse('text', { delta })));
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') { send(sse('error', { message: 'The agent declined this request.' })); return message; }
  if (message.stop_reason === 'max_tokens') { send(sse('error', { message: 'Reply was cut off; try a smaller request.' })); return message; }
  for (const block of message.content) {
    if (block.type === 'tool_use' && block.name === 'propose_change') send(sse('proposal', block.input)); // validated by example 03 before storing
  }
  send(sse('done', { stop_reason: message.stop_reason }));
  return message;
}

// Netlify Function wrapper (not executed in the self-test).
export default async (req) => {
  const client = new Anthropic({ apiKey: Netlify.env.get('ANTHROPIC_API_KEY') });
  const { system, messages } = await req.json(); // session + allow-listed agent checked before this point
  const body = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      try { await streamAgentReply({ client, system, messages, send: (s) => controller.enqueue(enc.encode(s)) }); }
      catch { controller.enqueue(enc.encode(sse('error', { message: 'Agent unavailable, try again.' }))); }
      controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
};

// ---- self-test with a fake Anthropic endpoint ----
if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const toolInput = { summary: 'Add Spanish label', files: [{ path: 'public/i18n/es.json', content: '{"book":"Reservar"}' }] };
  const events = [
    ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Here is ' } }],
    ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'the change.' } }],
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'propose_change', input: {} } }],
    ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(toolInput).slice(0, 20) } }],
    ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(toolInput).slice(20) } }],
    ['content_block_stop', { type: 'content_block_stop', index: 1 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 42 } }],
    ['message_stop', { type: 'message_stop' }],
  ];
  let sentBody, sentHeaders;
  const fakeFetch = async (url, init) => {
    sentBody = JSON.parse(init.body); sentHeaders = new Headers(init.headers);
    return new Response(events.map(([e, d]) => sse(e, d)).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const client = new Anthropic({ apiKey: 'test-key', fetch: fakeFetch, maxRetries: 0 });
  const out = [];
  const msg = await streamAgentReply({ client, system: 'You are Wren.', messages: [{ role: 'user', content: 'Add a Spanish label' }], send: (s) => out.push(s) });

  assert.equal(sentBody.model, 'claude-opus-5-5');
  assert.equal(sentBody.stream, true);
  assert.deepEqual(sentBody.thinking, { type: 'adaptive' });
  assert.equal(sentBody.tools[0].strict, true);
  assert.equal(sentBody.fallbacks, 'default');
  assert.match(sentHeaders.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
  assert.equal(msg.stop_reason, 'tool_use');
  const text = out.filter((s) => s.startsWith('event: text')).map((s) => JSON.parse(s.split('data: ')[1]).delta).join('');
  assert.equal(text, 'Here is the change.');
  const proposal = JSON.parse(out.find((s) => s.startsWith('event: proposal')).split('data: ')[1]);
  assert.deepEqual(proposal, toolInput);
  assert.ok(out.at(-1).startsWith('event: done'));
  console.log('example 01: streamed text, strict tool proposal and fallback params — passed');
}
