# Architecture
Browser -> static frontend -> HTTPS JSON API -> JSON files (DATA_DIR).

Every reply is {success, data, error}.
Endpoints: GET /api/health, /api/films, /api/taken?key=; POST /api/book, /api/account/{code,verify,me,update,logout,delete}.
me, update, logout and delete need a signed-in session. There are no admin roles, so no role-based access control yet.

Frontend scripts share one global scope and load in the order set in public/index.html.
The film and price list exists in both halves (frontend for display, backend as the authority). Change both.
