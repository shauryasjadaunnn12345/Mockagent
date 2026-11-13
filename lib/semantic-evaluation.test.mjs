import assert from "node:assert/strict";
import test from "node:test";
import { evaluateSemanticAnswer } from "./semantic-evaluation.ts";

test("judges a final answer against timestamped tool evidence", async () => {
  const previousEnvironment = {
    xaiKey: process.env.XAI_API_KEY,
    xaiModel: process.env.XAI_MODEL,
    xaiBaseUrl: process.env.XAI_API_BASE_URL,
    apiKey: process.env.SEMANTIC_JUDGE_API_KEY,
    model: process.env.SEMANTIC_JUDGE_MODEL,
    baseUrl: process.env.SEMANTIC_JUDGE_BASE_URL,
  };
  const previousFetch = globalThis.fetch;
  delete process.env.XAI_API_KEY;
  delete process.env.XAI_MODEL;
  delete process.env.XAI_API_BASE_URL;
  process.env.SEMANTIC_JUDGE_API_KEY = "test-key";
  process.env.SEMANTIC_JUDGE_MODEL = "test-model";
  process.env.SEMANTIC_JUDGE_BASE_URL = "https://judge.example/v1";
  let requestUrl = "";
  let requestBody = "";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = String(init?.body);
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({ passed: true, rationale: "The answer matches the latest status." }),
        },
      }],
    }), { status: 200 });
  };

  try {
    const result = await evaluateSemanticAnswer(
      "Use the latest order status.",
      "The order has shipped.",
      [{
        created_at: "2026-10-28T00:00:00.000Z",
        response_body: { status: "shipped" },
        scenario_name: null,
        scenario_step: null,
      }],
    );
    assert.deepEqual(result, {
      status: "passed",
      passed: true,
      rationale: "The answer matches the latest status.",
    });
    assert.equal(requestUrl, "https://judge.example/v1/chat/completions");
    const body = JSON.parse(requestBody);
    assert.equal(body.model, "test-model");
    assert.match(body.messages[1].content, /2026-10-28T00:00:00.000Z/);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousEnvironment.xaiKey === undefined) delete process.env.XAI_API_KEY;
    else process.env.XAI_API_KEY = previousEnvironment.xaiKey;
    if (previousEnvironment.xaiModel === undefined) delete process.env.XAI_MODEL;
    else process.env.XAI_MODEL = previousEnvironment.xaiModel;
    if (previousEnvironment.xaiBaseUrl === undefined) delete process.env.XAI_API_BASE_URL;
    else process.env.XAI_API_BASE_URL = previousEnvironment.xaiBaseUrl;
    if (previousEnvironment.apiKey === undefined) delete process.env.SEMANTIC_JUDGE_API_KEY;
    else process.env.SEMANTIC_JUDGE_API_KEY = previousEnvironment.apiKey;
    if (previousEnvironment.model === undefined) delete process.env.SEMANTIC_JUDGE_MODEL;
    else process.env.SEMANTIC_JUDGE_MODEL = previousEnvironment.model;
    if (previousEnvironment.baseUrl === undefined) delete process.env.SEMANTIC_JUDGE_BASE_URL;
    else process.env.SEMANTIC_JUDGE_BASE_URL = previousEnvironment.baseUrl;
  }
});

test("uses the Baseten hackathon model when optional judge settings are omitted", async () => {
  const previousEnvironment = {
    xaiKey: process.env.XAI_API_KEY,
    xaiModel: process.env.XAI_MODEL,
    xaiBaseUrl: process.env.XAI_API_BASE_URL,
    apiKey: process.env.SEMANTIC_JUDGE_API_KEY,
    model: process.env.SEMANTIC_JUDGE_MODEL,
    baseUrl: process.env.SEMANTIC_JUDGE_BASE_URL,
  };
  const previousFetch = globalThis.fetch;
  delete process.env.XAI_API_KEY;
  delete process.env.XAI_MODEL;
  delete process.env.XAI_API_BASE_URL;
  process.env.SEMANTIC_JUDGE_API_KEY = "test-key";
  delete process.env.SEMANTIC_JUDGE_MODEL;
  delete process.env.SEMANTIC_JUDGE_BASE_URL;
  let requestUrl = "";
  let requestBody = "";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = String(init?.body);
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({ passed: true, rationale: "Evidence supports the answer." }),
        },
      }],
    }), { status: 200 });
  };

  try {
    const result = await evaluateSemanticAnswer(
      "Use the tool output.",
      "The order shipped.",
      [{
        created_at: "2026-10-28T00:00:00.000Z",
        response_body: { status: "shipped" },
        scenario_name: null,
        scenario_step: null,
      }],
    );
    assert.equal(result.status, "passed");
    assert.equal(requestUrl, "https://inference.baseten.co/v1/chat/completions");
    assert.equal(JSON.parse(requestBody).model, "meta-models/muse-spark-open-1026");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousEnvironment.xaiKey === undefined) delete process.env.XAI_API_KEY;
    else process.env.XAI_API_KEY = previousEnvironment.xaiKey;
    if (previousEnvironment.xaiModel === undefined) delete process.env.XAI_MODEL;
    else process.env.XAI_MODEL = previousEnvironment.xaiModel;
    if (previousEnvironment.xaiBaseUrl === undefined) delete process.env.XAI_API_BASE_URL;
    else process.env.XAI_API_BASE_URL = previousEnvironment.xaiBaseUrl;
    if (previousEnvironment.apiKey === undefined) delete process.env.SEMANTIC_JUDGE_API_KEY;
    else process.env.SEMANTIC_JUDGE_API_KEY = previousEnvironment.apiKey;
    if (previousEnvironment.model === undefined) delete process.env.SEMANTIC_JUDGE_MODEL;
    else process.env.SEMANTIC_JUDGE_MODEL = previousEnvironment.model;
    if (previousEnvironment.baseUrl === undefined) delete process.env.SEMANTIC_JUDGE_BASE_URL;
    else process.env.SEMANTIC_JUDGE_BASE_URL = previousEnvironment.baseUrl;
  }
});

test("uses configured Grok as the Semantic QA judge", async () => {
  const previousEnvironment = {
    xaiKey: process.env.XAI_API_KEY,
    xaiModel: process.env.XAI_MODEL,
    xaiBaseUrl: process.env.XAI_API_BASE_URL,
    apiKey: process.env.SEMANTIC_JUDGE_API_KEY,
    model: process.env.SEMANTIC_JUDGE_MODEL,
    baseUrl: process.env.SEMANTIC_JUDGE_BASE_URL,
  };
  const previousFetch = globalThis.fetch;
  process.env.XAI_API_KEY = "test-xai-key";
  process.env.XAI_MODEL = "grok-4.7";
  process.env.XAI_API_BASE_URL = "https://api.x.ai/v1";
  delete process.env.SEMANTIC_JUDGE_API_KEY;
  delete process.env.SEMANTIC_JUDGE_MODEL;
  delete process.env.SEMANTIC_JUDGE_BASE_URL;
  let requestUrl = "";
  let requestBody = "";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = String(init?.body);
    return new Response(JSON.stringify({
      id: "resp_xai_judge",
      output: [{
        type: "message",
        content: [{
          type: "output_text",
          text: JSON.stringify({ passed: true, rationale: "Grok judged the supplied evidence." }),
        }],
      }],
    }), { status: 200 });
  };

  try {
    const result = await evaluateSemanticAnswer(
      "Use the tool output.",
      "The order shipped.",
      [{
        created_at: "2026-10-28T00:00:00.000Z",
        response_body: { status: "shipped" },
        scenario_name: null,
        scenario_step: null,
      }],
    );
    assert.equal(result.status, "passed");
    assert.equal(requestUrl, "https://api.x.ai/v1/responses");
    assert.equal(JSON.parse(requestBody).model, "grok-4.7");
    assert.deepEqual(JSON.parse(requestBody).text.format, { type: "json_object" });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousEnvironment.xaiKey === undefined) delete process.env.XAI_API_KEY;
    else process.env.XAI_API_KEY = previousEnvironment.xaiKey;
    if (previousEnvironment.xaiModel === undefined) delete process.env.XAI_MODEL;
    else process.env.XAI_MODEL = previousEnvironment.xaiModel;
    if (previousEnvironment.xaiBaseUrl === undefined) delete process.env.XAI_API_BASE_URL;
    else process.env.XAI_API_BASE_URL = previousEnvironment.xaiBaseUrl;
    if (previousEnvironment.apiKey === undefined) delete process.env.SEMANTIC_JUDGE_API_KEY;
    else process.env.SEMANTIC_JUDGE_API_KEY = previousEnvironment.apiKey;
    if (previousEnvironment.model === undefined) delete process.env.SEMANTIC_JUDGE_MODEL;
    else process.env.SEMANTIC_JUDGE_MODEL = previousEnvironment.model;
    if (previousEnvironment.baseUrl === undefined) delete process.env.SEMANTIC_JUDGE_BASE_URL;
    else process.env.SEMANTIC_JUDGE_BASE_URL = previousEnvironment.baseUrl;
  }
});

test("returns a clear semantic error when a run has no successful tool evidence", async () => {
  const result = await evaluateSemanticAnswer("Use evidence.", "The answer.", []);
  assert.equal(result.status, "error");
  assert.equal(result.passed, null);
  assert.match(result.rationale, /No successful tool outputs/);
});
