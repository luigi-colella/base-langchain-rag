import type { Embeddings } from "@langchain/core/embeddings";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { AiModule } from "../../../src/server/ai/ai.module.js";
import { EMBEDDINGS } from "../../../src/server/ai/tokens.js";
import { validateEnvironment } from "../../../src/server/config/environment.js";

// Two modules that import AiModule, as the ingestion and the RAG do.
@Module({
  imports: [AiModule],
  providers: [
    {
      provide: "ingestion",
      inject: [EMBEDDINGS],
      useFactory: (e: Embeddings) => e,
    },
  ],
  exports: ["ingestion"],
})
class Ingestion {}

@Module({
  imports: [AiModule],
  providers: [
    {
      provide: "retrieval",
      inject: [EMBEDDINGS],
      useFactory: (e: Embeddings) => e,
    },
  ],
  exports: ["retrieval"],
})
class Retrieval {}

describe("AiModule", () => {
  it("gives the ingestion and the retrieval the same embeddings instance", async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: validateEnvironment,
        }),
        Ingestion,
        Retrieval,
      ],
    }).compile();
    expect(moduleRef.get("ingestion")).toBe(moduleRef.get("retrieval"));
    await moduleRef.close();
  });
});
