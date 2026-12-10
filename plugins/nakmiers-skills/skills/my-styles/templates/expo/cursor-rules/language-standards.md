---
description: 'Language and communication standards for code, comments, and AI responses'
alwaysApply: true
---

# Language & Communication Standards

## Code Language Rules

- **Always use English for variable names** - All variables, functions, and identifiers must be in English
- **Always use English for code comments** - All comments in code must be written in English
- **Comments must start with a capital letter** - All comments must begin with a capital letter
- **Always use English for function names** - All function and method names must be in English
- **Always use English for type definitions** - All TypeScript interfaces, types, and enums must use English names
- **Single-statement code blocks must not use curly braces** - If a code block contains only one statement, omit the curly braces

## Examples

### ✅ Correct - English Variables

```typescript
const userName = 'John'
const transactionAmount = 100
const isActive = true

function getUserData() {
  // Get user data from API
  return userService.getUser()
}
```

### ❌ Incorrect - Non-English Variables

```typescript
const tenNguoiDung = 'John' // Vietnamese
const montantTransaction = 100 // French
const istAktiv = true // German
```

## Comments

All comments must be in English and start with a capital letter:

```typescript
// ✅ Correct
// Calculate total amount for the transaction
const total = amount + tax

// ❌ Incorrect
// calculate total amount for the transaction (lowercase)
// Tính tổng số tiền cho giao dịch (non-English)
const total = amount + tax
```

## Code Block Style

Single-statement code blocks must not use curly braces:

```typescript
// ✅ Correct - Single statement without braces
if (condition) doSomething()
if (condition) return value
while (condition) processItem()
for (const item of items) handleItem(item)

// ❌ Incorrect - Single statement with braces
if (condition) {
  doSomething()
}
if (condition) {
  return value
}

// ✅ Correct - Multiple statements require braces
if (condition) {
  doSomething()
  doSomethingElse()
  return value
}
```

## AI Response Language

- **AI responses must be in English only** - All AI-generated code, explanations, and responses must be in English
- **No translations** - Do not translate code, comments, or technical terms to other languages
- **English documentation** - All documentation, README files, and code explanations must be in English

## Code Review

When reviewing code:

- Reject code with non-English variable names
- Reject code with non-English comments
- Reject comments that don't start with a capital letter
- Reject single-statement code blocks that use curly braces
- Ensure all identifiers follow English naming conventions

## Exception

- **Translation files** - Files in `messages/` directory (like `en.json`, `vi.json`) are for i18n and can contain translations
- **User-facing strings** - UI text displayed to users can be translated via i18n system
