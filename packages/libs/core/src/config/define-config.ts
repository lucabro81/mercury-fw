/**
 * The instance composition config contract and its `defineMercuryConfig`
 * helper. A Mercury instance is composed by declaring, in one place, which
 * plugins it runs — the way a Nuxt/Vite project declares its config through a
 * `defineConfig` call in a `*.config.ts` file. `defineMercuryConfig` adds no
 * runtime behavior; it exists purely so the app-root `mercury.config.ts` gets
 * editor/compiler support (the argument is checked against `MercuryConfig`) and
 * so there is a single, stable seam the composition root reads from.
 *
 * This is the minimal foundational slice of a broader composition rethink: for
 * now the config carries only the plugin list. Per-plugin configuration and the
 * eventual retirement of the file-based cli-configs are deliberately not here.
 */
import type { ModelSettings, Plugin } from "@mercury-fw/plugin-types";
import type { MercuryModels } from "../model/models.ts";
import type { TurnOutputConfig } from "../session/turn-output.ts";
import type { AuthPlugin, ChannelPlugin, ConversationStorePlugin, DirectoryPlugin, OutputMode, VectorIndexPlugin } from "@mercury-fw/channel-types";
import type { Persona } from "../session/system-prompt.ts";
import type { Messages } from "../i18n/i18n.ts";
import type { MercuryTraces } from "../traces/trace-loader.ts";

export type { MercuryTraces };

/** Who may talk to the instance and what they may use, on top of the directory. */
export type MercuryAccess = {
  /** What to do with someone the directory doesn't know: `refuse` (the default) or `allow`, taking them as the channel says, with no roles. Without a directory everyone is known. */
  unknown?: "refuse" | "allow";
  /** The installer's restriction: a plugin, by name, only for people holding one of these roles. The terminal is exempt. */
  plugins?: Record<string, { roles: string[] }>;
};

/**
 * The languages the instance speaks. Every text a person sees is in English
 * unless the instance ships a language file: `locales` maps a language tag
 * (`it`, `pt-br`) to that file's texts, keyed as the packages declare them
 * (`core.access.unknown`, …); an `en` file overrides English. Each person
 * gets the language they saved, then the one their client asks for when the
 * channel passes it on (`InboundTurn.languageHint`), then `defaultLocale`
 * (English when left out). A key a language's file lacks shows as the key
 * itself. `timeZone` is where the instance's people are, for the stamp on
 * each turn (#293): it applies to whoever saved none and whose channel says
 * none.
 */
export type MercuryI18n = {
  /** The language of whoever hasn't picked one and whose client asks for none the instance ships; `en` or a key of `locales`. */
  defaultLocale?: string;
  /** The instance's language files, by language tag. */
  locales?: Record<string, Messages>;
  /** The time zone of whoever saved none and whose channel says none, as its IANA name (`Europe/Rome`); the process's when left out. */
  timeZone?: string;
};

/**
 * How a declared model generates (`server.model(name, settings)`, on
 * a server from `@mercury-fw/provider-ollama` or another provider package), for every
 * call on it. Every entry is optional: one left out (or `undefined`, an empty
 * variable read with `envNumber`) isn't sent, so the model's own value on its
 * server applies. A value out of its range stops the start.
 */
export type MercuryModel = ModelSettings;

/**
 * One context profile: the plugins whose layers the model reads, in order
 * (each must be in `plugins` and contribute a `context` layer), how many
 * characters of them it reads at most, and the plugin that keeps the
 * conversation (`conversation`: in `plugins`, contributing a `conversation`).
 * A shared space keeps the conversation of the profile of whoever wrote first.
 * `maxSteps` is how many model steps a turn of whoever has the profile takes
 * at most: a whole number from 1 up, or `false` for no limit (for a channel
 * whose interface lets the person stop the generation); 100 when left out.
 */
export type ContextProfile = {
  layers: Plugin[];
  budget: { maxChars: number };
  conversation?: Plugin;
  maxSteps?: number | false;
};

/**
 * What the model reads besides the conversation, by profile. `default` is
 * required: it's everyone's unless `assign` gives them another, the first
 * profile in `assign`, in the order written, that names one of their roles.
 * The terminal always uses `default`.
 */
export type MercuryContext<P extends string = string> = {
  profiles: { [K in "default" | P]: ContextProfile };
  assign?: { [K in Exclude<P, "default">]?: string[] };
};

/** The shape of a Mercury instance's composition config: the tool plugins
 * and the channel plugins (each enabled by being declared here: declared =
 * active), each loaded by its own loader, the auth providers that tell a
 * channel like HTTP who is calling (one, or several tried in order; that
 * channel won't start without one),
 * the directory that tells the core who that is and their roles, the vector
 * index the memory is found in (`vectorIndex`; none, no memory), the store
 * the conversations are kept in (`conversationStore`; none, no archive), who may
 * use what (`access`), the languages it speaks (`i18n`), the assistant's
 * persona (its identity and tone; the defaults when left out), the models it
 * runs on (`models`), where the traces of what it does go (`traces`),
 * what the model reads besides the conversation (`context`), what a turn
 * returns (`output`), plus the app's own version (`version`). */
export type MercuryConfig<P extends string = string> = {
  plugins: Plugin[];
  /** The models the instance runs on, by role: `turn` (required), `background` (the turn's when left out), `embedding` (needed with `vectorIndex`). */
  models: MercuryModels;
  channels?: ChannelPlugin<OutputMode>[];
  auth?: AuthPlugin | AuthPlugin[];
  directory?: DirectoryPlugin;
  /** Where what's found by meaning is kept: the episodic memory, the semantic facts, the procedural corrections and `recall_verbatim`'s search. Left out, none of them runs. */
  vectorIndex?: VectorIndexPlugin;
  /** Where what was said is kept: every conversation's messages, read back to reopen and list them, and their titles, written by the plugins that need it (`@mercury-fw/archive`, `@mercury-fw/titles`). Left out, nothing is archived (and `recall_verbatim` has nothing to search). */
  conversationStore?: ConversationStorePlugin;
  access?: MercuryAccess;
  i18n?: MercuryI18n;
  persona?: Persona;
  /** Where the events of what the instance does go (`sink`) and how much they carry (`level`: `meta`, the default, or `args`). Left out, nothing is recorded. */
  traces?: MercuryTraces;
  /** What the model reads besides the conversation: profiles of plugins' layers, with a budget, assigned by role. Left out, nothing is added. */
  context?: MercuryContext<P>;
  /**
   * What a turn returns: `"text"`, the model's answer (the default, as when
   * left out); `{ tool: toolOf(plugin, name) }`, the result of that tool ends
   * the turn; `{ schema }`, an object matching the schema. `validate` checks
   * the value further and `retries` (2 by default) is how many times the model
   * is told the exact error and tries again before the turn fails with a
   * `TurnOutputError`. Every channel must handle the output
   * (`ChannelPlugin.outputs`), or the instance doesn't start; `defineMercuryConfig`
   * refuses it at the type level when the channels' types say what they take.
   */
  output?: TurnOutputConfig;
  /** The app's version, as its `package.json` has it (`version: pkg.version`), shown next to the framework's on the HTTP channel's `GET /version`. Shown as is, never changed by Mercury. Left out (or empty), nothing is shown. */
  version?: string;
};

/** The mode of an `output`, as a channel declares the ones it takes. */
type ModeOf<O> = O extends { tool: unknown } ? "tool" : O extends { schema: unknown } ? "schema" : "text";

/** What a channel's type says it takes, besides text (see `ChannelPlugin`). */
type OutputsOf<C> = C extends { outputs?: readonly (infer M)[] } ? M : never;

/** The channels of `C` (the `channels` tuple, each element kept apart) that don't take `O`'s mode. */
type Refusing<O, C extends readonly unknown[]> = { [K in keyof C]: ModeOf<O> extends "text" | OutputsOf<C[K]> ? never : C[K] }[number];

/**
 * `{}` when every channel of `C` takes `O`'s mode, or else an `output` the
 * config's can't match, whose type is the error the person reads. A channel
 * whose type doesn't narrow its outputs (an untyped literal) passes: the
 * startup check still stops it.
 */
type OutputCheck<O, C extends readonly unknown[]> = [Refusing<O, C>] extends [never]
  ? {}
  : { output: `a channel in "channels" doesn't take the "${ModeOf<O>}" output` };

/**
 * Identity + typing helper for `mercury.config.ts`. Returns its argument
 * unchanged; its only job is to type the config literal against `MercuryConfig`
 * at the call site, exactly like `defineConfig` in the Vite/Nuxt ecosystem. It
 * also refuses an `output` one of the `channels` doesn't take, by their types
 * (see `ChannelPlugin`).
 */
export function defineMercuryConfig<const P extends string = never, const C extends readonly ChannelPlugin<OutputMode>[] = [], O extends TurnOutputConfig = "text">(
  config: Omit<MercuryConfig<P>, "channels" | "output"> & { channels?: C; output?: O } & OutputCheck<O, C>,
): MercuryConfig {
  return config as MercuryConfig;
}
