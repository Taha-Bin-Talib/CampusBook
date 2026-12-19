## 2.2: Auth, validation and route protection (Sprint 2)

**What I built:** Signup and login routes that store passwords as bcrypt hashes and hand back a JWT. Two middleware functions, `requireAuth` (is there a valid token?) and `requireAdmin` (is the user an admin?), that later routes put in front of their handlers. A `validate(schema)` middleware that checks the request with Zod and returns a 400 listing each bad field.

**Files:**
- `backend/src/routes/auth.js`: `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/me`, plus the Zod schemas.
- `backend/src/middleware/auth.js`: `signToken`, `requireAuth`, `requireAdmin`.
- `backend/src/middleware/validate.js`: turns a Zod failure into `AppError('VALIDATION_ERROR', 400, ...)`.
- `backend/tests/auth.test.js`: 28 Jest + supertest tests using an in-memory fake of Prisma.

**OS concepts:** This task is mostly web security, but two OS ideas appear. bcrypt is deliberately slow (cost 10 means 2^10 rounds) and runs in a libuv worker thread, so hashing does not block Node's single event loop. The secret `JWT_SECRET` comes from the process environment, not from code, so it never enters git. The core's lock ordering and Banker's algorithm are not part of this task.

**How to demo it:**
```
cd backend && npm test        # 28 passed
curl -X POST localhost:4000/api/auth/signup -H 'content-type: application/json' \
  -d '{"name":"Ali","email":"ali@umt.edu.pk","password":"password123"}'      # 201 {user, token}
curl -X POST localhost:4000/api/auth/signup -H 'content-type: application/json' \
  -d '{"name":"Ali","email":"ali@gmail.com","password":"password123"}'       # 400 VALIDATION_ERROR
curl localhost:4000/api/me                                                   # 401
curl localhost:4000/api/me -H "Authorization: Bearer <token>"                # 200 {user}
```

**Likely viva questions:**
1. *Why hash passwords, and why bcrypt?* If the database leaks, plain passwords are exposed everywhere users reuse them. bcrypt adds a random salt and is slow on purpose, so guessing millions of passwords is expensive.
2. *What is inside the JWT and who can change it?* `{sub, role, iat, exp}`. Anyone can read it, but nobody can change it without the secret, because the signature would no longer match. That is why the server trusts the role inside it.
3. *Why does a wrong email and a wrong password give the same message?* So an attacker cannot find out which emails have accounts. I also run a dummy bcrypt compare for unknown emails so the response time does not give it away either.
4. *Why pin the algorithm to HS256 in `jwt.verify`?* Otherwise a forged token could name a weak algorithm such as `none` and skip the signature check. There is a test for this.
5. *What is the difference between 401 and 403?* 401 means the server does not know who you are (no or bad token). 403 means it knows who you are, but you are not allowed (a USER calling an admin route).
