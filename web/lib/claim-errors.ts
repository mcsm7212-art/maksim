// What a person reads when their words claim a license nobody has checked. Apart from the checks themselves (lib/claims.ts):
// those carry large word tables, and most pages only show these sentences.
/** A person's name (the name clients see). */
export const NAME_CLAIM_ERROR = 'Your name cannot say “licensed”, “contractor”, “bonded” or “CSLB”. A license NovaFides checked shows on your page as its own badge.';
/** A business name without a license NovaFides checked. */
export const CLAIM_ERROR = 'Without a license NovaFides has checked, a business name cannot say “licensed”, “contractor”, “bonded” or “CSLB”: in California only licensed contractors may say that.';
/** The own trade without a license NovaFides checked. */
export const TRADE_CLAIM_ERROR = 'Without a license NovaFides has checked, your trade cannot say “licensed”, “contractor”, “bonded” or “CSLB”: in California only licensed contractors may say that.';
/** The description, experience, skills and area without a license NovaFides checked. */
export const TEXT_CLAIM_ERROR = 'Without a license NovaFides has checked, your description, experience, skills and area cannot claim a license: “licensed”, “bonded”, “CSLB”, a license number, or calling yourself a contractor. You may write that you are not licensed or that you worked for a contractor. Your page shows your license status on its own.';
/** The languages field: only languages, for everyone. */
export const LANG_CLAIM_ERROR = 'Languages: list only the languages you speak, in ordinary letters (for example: English, Spanish). This field cannot say “licensed”, “contractor”, “bonded” or “CSLB”.';
/** The short address (novafides.pro/…), printed on business cards. */
export const HANDLE_CLAIM_ERROR = 'Your short address cannot say “licensed”, “contractor”, “bonded” or “CSLB”.';
/** The site's own name as somebody else's (0111): on a page and on a company, and as the name of a person. */
export const SITE_NAME_ERROR = 'This name belongs to the site itself. Write your own name or the name of your business.';
export const SITE_PERSON_ERROR = 'This name belongs to the site itself. Write your own name.';
/** Names, business names and own trades. */
export const LETTERS_ERROR = 'Your name, business name and trade can use Latin letters, digits and common signs only.';
/** The description, experience, skills and area. */
export const TEXT_LETTERS_ERROR = 'Your description, experience, skills and area have letters of another alphabet that only look Latin. Please type them with ordinary letters.';
/** An older text that claims a license while there is no checked license: clients do not see it. */
export const HIDDEN_TEXT_NOTE = 'Clients do not see this text now: it claims a license, and NovaFides has no checked license for you at the moment. Change the text, or have your license checked again.';
