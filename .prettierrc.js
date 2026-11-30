export default {
  tabWidth: 2,
  semi: false,
  singleQuote: true,
  trailingComma: 'none',
  overrides: [
    {
      files: [
        'scripts/update-pr-review-status.js',
        'scripts/update-pr-review-status.test.js'
      ],
      options: { printWidth: 120 }
    }
  ]
}
