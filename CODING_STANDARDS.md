# Coding standards

Write clean, functional, composable code. Prefer `const` and immutable data over `let` and mutation. Keep generators and executors close to the matching upstream Nx code, for example the `@nx/node` application generator, so the two are easy to compare.

## Comments

Write code that explains itself, and improve a name or extract a function before you reach for a comment. Do not describe what the code does.

Add a comment only for context that the code cannot express, and keep it to that context:

- The reason for code that looks wrong or unnecessary, such as a constraint of Nx, Forge, or a package manager.
- A link to the issue or documentation that justifies the code.
- An explanation of code that stays hard to follow after you have simplified it.

Keep the comments of code that mirrors upstream Nx code, so the two stay easy to compare. Record design decisions in `architecture/decisions/`, not in comments.
