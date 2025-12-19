const app = require("./app");
require("./config/db");

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`✅ Econnect Server running on port ${PORT}`);
});
