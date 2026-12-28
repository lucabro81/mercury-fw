# @mercury-fw/archive

## 0.87.0

### Patch Changes

- Updated dependencies [d005d50]
  - @mercury-fw/plugin-types@0.87.0

## 0.86.0

### Patch Changes

- Updated dependencies [c966789]
  - @mercury-fw/plugin-types@0.86.0

## 0.85.0

### Patch Changes

- @mercury-fw/plugin-types@0.85.0

## 0.84.0

### Patch Changes

- @mercury-fw/plugin-types@0.84.0

## 0.83.0

### Patch Changes

- aa78a98: - README: which `mfw create` templates have it
  - @mercury-fw/plugin-types@0.83.0

## 0.82.4

### Patch Changes

- a6fac88: - `package.json` declares the capabilities it needs, uses or provides (`mercury.needs`, `mercury.uses`, `mercury.provides`), which its page on the documentation site shows with the packages on the other side
  - @mercury-fw/plugin-types@0.82.4

## 0.82.3

### Patch Changes

- @mercury-fw/plugin-types@0.82.3

## 0.82.2

### Patch Changes

- 7ed74ff: - README: the package's full documentation (adding it, what it needs in production), also its page on the docs site
  - `package.json`: a `description`
  - @mercury-fw/plugin-types@0.82.2

## 0.82.1

### Patch Changes

- @mercury-fw/plugin-types@0.82.1

## 0.82.0

### Patch Changes

- @mercury-fw/plugin-types@0.82.0

## 0.81.0

### Patch Changes

- @mercury-fw/plugin-types@0.81.0

## 0.80.0

### Patch Changes

- @mercury-fw/plugin-types@0.80.0

## 0.79.2

### Patch Changes

- @mercury-fw/plugin-types@0.79.2

## 0.79.1

### Patch Changes

- @mercury-fw/plugin-types@0.79.1

## 0.79.0

### Patch Changes

- Updated dependencies [7faedea]
  - @mercury-fw/plugin-types@0.79.0

## 0.78.0

### Patch Changes

- Updated dependencies [c3853f8]
  - @mercury-fw/plugin-types@0.78.0

## 0.77.0

### Patch Changes

- @mercury-fw/plugin-types@0.77.0

## 0.76.0

### Patch Changes

- Updated dependencies [6534831]
  - @mercury-fw/plugin-types@0.76.0

## 0.75.0

### Minor Changes

- 21716af: - new `@mercury-fw/archive`: `archive()`, every conversation word for word in the conversation store, from each turn's and resolved confirmation's record, never the operator's; `needs: ["conversationStore"]`; in the framework's fixed group
  - new `@mercury-fw/titles`: `titles()`, each conversation's generated title after the first turn the person wrote, as the `titles:title` job on the background model, never replacing the person's; `needs: ["conversationStore"]`; in the framework's fixed group
  - new `@mercury-fw/profile`: `profile()`, the tools `set_preferred_name`, `set_time_zone`, `set_preferred_language` and the system prompt's lines on the name, on `ctx.profiles`; in the framework's fixed group
  - plugin contract: `onTurnRecord(record)`, every turn the model ran (`outcome` `"done"`, `"cancelled"`, `"failed"`) and every resolved confirmation, as a `TurnRecord` (`TurnRecordOfTurn`, `TurnRecordOfConfirmation`)
  - plugin contract: `archivedMessages(record)`, the messages an archive keeps of a record, in the `StoredMessage` shape
  - `plugin.hook` events for `onTurnRecord`
  - a conversation store declared with no plugin needing it is a line in the log at startup
  - an opening turn tells the model to save the person's name only when it has `set_preferred_name`
  - the person's archived message is timestamped when its turn started running, the answer when the turn ended
  - **Breaking:** the core no longer writes the archive, titles conversations or offers `set_preferred_name`, `set_time_zone`, `set_preferred_language`: declare `archive()`, `titles()`, `profile()`
  - **Breaking:** no `title` event in the traces: a title is the `titles:title` `background.job`; an archive write that fails is a failed `plugin.hook`, no `system.error` with area `archive`
  - `mfw create` declares `archive()`, `titles()`, `profile()` in `plugins`
  - **Migration:** `bun add @mercury-fw/archive @mercury-fw/titles @mercury-fw/profile`, then in `mercury.config.ts` add `import { archive } from "@mercury-fw/archive";`, `import { titles } from "@mercury-fw/titles";`, `import { profile } from "@mercury-fw/profile";` and `archive(), titles(), profile()` to `plugins`

### Patch Changes

- Updated dependencies [21716af]
- Updated dependencies [4d0c1ed]
- Updated dependencies [bf7b7f3]
  - @mercury-fw/plugin-types@0.75.0
