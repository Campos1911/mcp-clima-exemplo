import { describe, expect, it } from "vitest";
import {
  getWeatherReportPrompt,
  InvalidParamsError,
  weatherReportPromptDefinition,
} from "../../src/handlers/prompts.js";

describe("getWeatherReportPrompt", () => {
  it("should return a user message containing the location and a summary instruction when given a valid pt-BR traveler request", () => {
    const result = getWeatherReportPrompt({
      location: "Recife",
      audience: "viajante",
      language: "pt-BR",
    });

    expect(result.description).toContain("Recife");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe("user");
    expect(result.messages[0].content.type).toBe("text");
    expect(result.messages[0].content.text).toContain("Recife");
    expect(result.messages[0].content.text.toLowerCase()).toContain("resumo");
  });

  it("should throw an InvalidParamsError with code -32602 when audience is outside the supported enum", () => {
    try {
      getWeatherReportPrompt({
        location: "Recife",
        audience: "turista",
        language: "pt-BR",
      });
      throw new Error("expected getWeatherReportPrompt to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidParamsError);
      expect((error as InvalidParamsError).code).toBe(-32602);
      expect((error as Error).message).toContain("audience");
    }
  });

  it("should throw an InvalidParamsError with code -32602 when location is empty", () => {
    try {
      getWeatherReportPrompt({
        location: "",
        audience: "leigo",
        language: "pt-BR",
      });
      throw new Error("expected getWeatherReportPrompt to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidParamsError);
      expect((error as InvalidParamsError).code).toBe(-32602);
      expect((error as Error).message).toContain("location");
    }
  });

  it("should throw an InvalidParamsError with code -32602 when language is outside the supported enum", () => {
    try {
      getWeatherReportPrompt({
        location: "Recife",
        audience: "leigo",
        language: "es",
      });
      throw new Error("expected getWeatherReportPrompt to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidParamsError);
      expect((error as InvalidParamsError).code).toBe(-32602);
      expect((error as Error).message).toContain("language");
    }
  });

  it("should default audience to leigo and language to pt-BR when optional arguments are omitted", () => {
    const result = getWeatherReportPrompt({ location: "Recife" });

    expect(result.description).toContain("Recife");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe("user");
    expect(result.messages[0].content.type).toBe("text");
    expect(result.messages[0].content.text).toContain("Recife");
    expect(result.messages[0].content.text.toLowerCase()).toContain("resumo");
  });

  it("should return an English summary instruction when language is en", () => {
    const result = getWeatherReportPrompt({
      location: "London",
      audience: "viajante",
      language: "en",
    });

    expect(result.description).toContain("London");
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe("user");
    expect(result.messages[0].content.type).toBe("text");
    expect(result.messages[0].content.text).toContain("London");
    expect(result.messages[0].content.text.toLowerCase()).toContain("summary");
  });
});

describe("weatherReportPromptDefinition", () => {
  it("should expose the weather_report prompt metadata with the expected arguments", () => {
    expect(weatherReportPromptDefinition.name).toBe("weather_report");
    expect(weatherReportPromptDefinition.arguments).toEqual([
      { name: "location", description: "Cidade ou local para o resumo climático", required: true },
      {
        name: "audience",
        description: "Público-alvo do resumo: leigo, agronomo ou viajante",
        required: false,
      },
      {
        name: "language",
        description: "Idioma do resumo: pt-BR ou en",
        required: false,
      },
    ]);
  });
});
