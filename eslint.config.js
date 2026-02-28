module.exports = {
  "env": {
    "node": true,
    "es2021": true
  },
  "extends": [
    "eslint:recommended",
    "plugin:prettier/recommended"
  ],
  "parserOptions": {
    "ecmaVersion": 2021
  },
  "plugins": [
    "prettier"
  ],
  "rules": {
    "prettier/prettier": "error",
    "no-var": "error",
    "prefer-const": "error",
    "no-undef": "error",
    "no-unused-vars": ["error", { "vars": "all", "args": "after-used", "argsIgnorePattern": "^_" }],
    "no-use-before-define": "error",
    "no-unexpected-function": "error",
    "no-sequences": "error",
    "no-lonely-if": "error",
    "no-empty": "error",
    "no-extra-parens": "error",
    "no-extra-semi": "error"
  },
  "prettier/prettier": {
    "trailingComma": "es5",
    "singleQuote": true,
    "printWidth": 100,
    "tabWidth": 2,
    "semi": false,
    "arrowParens": "always",
    "bracketSpacing": true,
    "jsxBracketSameLine": false,
    "jsxSingleQuote": false,
    "importOrderCaseInsensitive": true,
    "importOrder": [
      "builtin",
      "external",
      "internal",
      "parent",
      "sibling",
      "index"
    ],
    "importOrderSeparation": true,
    "importOrderCaseInsensitive": true,
    "overrides": [
      {
        "files": "*.ts",
        "options": {
          "importOrderCaseInsensitive": false,
          "importOrder": ["builtin", "external", "internal", "parent", "sibling", "index"]
        }
      }
    ]
  }
};
