;; MJML core syntax highlighting (semantic captures to match TS)

;; Tags
(STag (Name) @tag)
(ETag (Name) @tag)
(EmptyElemTag (Name) @tag)

;; Attributes
(Attribute (Name) @property)
(Attribute (AttValue) @string)

;; Entities
(EntityRef) @constant.builtin
(CharRef) @constant.builtin

;; Comments
(Comment) @comment

;; Text content
(CharData) @markup

;; CDATA
(CDSect
  (CDStart) @markup.heading
  (CData) @markup.raw
  "]]>" @markup.heading)

;; Delimiters & punctuation
[
 "<?" "?>"
 "<!" "]]>"
 "<" ">"
 "</" "/>"
] @punctuation.delimiter

[ "(" ")" "[" "]" ] @punctuation.bracket

[ "\"" "'" ] @punctuation.delimiter

[ "," "|" "=" ] @operator

;; Errors
(ERROR) @error
