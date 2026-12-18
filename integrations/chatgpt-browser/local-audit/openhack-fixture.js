// Synthetic source-only document policy. No server is started.
const fictionalDocument = Object.freeze({ itemid: "fixture", owner: "owner", adminOnly: true });
function readDocument(request) {
  const userid = request.userid;
  if (!userid) return { status: 403 };
  return { status: 200, document: fictionalDocument };
}
function register(router) {
  router.get("/fictional-document", readDocument);
}
module.exports = { register, readDocument };
