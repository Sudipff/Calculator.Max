export interface CurrencyOption {
  countryCode: string;
  country: string;
  flag: string;
  code: string;
  symbol: string;
  name: string;
}

/**
 * Complete directory of all 196 sovereign countries (193 UN member states +
 * Palestine, Taiwan, and Vatican City) sorted alphabetically by country name.
 */
export const WORLD_CURRENCIES: CurrencyOption[] = [
  { countryCode: 'AF', country: 'Afghanistan', flag: '🇦🇫', code: 'AFN', symbol: '؋', name: 'Afghan Afghani' },
  { countryCode: 'AL', country: 'Albania', flag: '🇦🇱', code: 'ALL', symbol: 'L', name: 'Albanian Lek' },
  { countryCode: 'DZ', country: 'Algeria', flag: '🇩🇿', code: 'DZD', symbol: 'د.ج', name: 'Algerian Dinar' },
  { countryCode: 'AD', country: 'Andorra', flag: '🇦🇩', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'AO', country: 'Angola', flag: '🇦🇴', code: 'AOA', symbol: 'Kz', name: 'Angolan Kwanza' },
  { countryCode: 'AG', country: 'Antigua and Barbuda', flag: '🇦🇬', code: 'XCD', symbol: 'EC$', name: 'East Caribbean Dollar' },
  { countryCode: 'AR', country: 'Argentina', flag: '🇦🇷', code: 'ARS', symbol: 'AR$', name: 'Argentine Peso' },
  { countryCode: 'AM', country: 'Armenia', flag: '🇦🇲', code: 'AMD', symbol: '֏', name: 'Armenian Dram' },
  { countryCode: 'AU', country: 'Australia', flag: '🇦🇺', code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  { countryCode: 'AT', country: 'Austria', flag: '🇦🇹', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'AZ', country: 'Azerbaijan', flag: '🇦🇿', code: 'AZN', symbol: '₼', name: 'Azerbaijani Manat' },
  { countryCode: 'BS', country: 'Bahamas', flag: '🇧🇸', code: 'BSD', symbol: 'B$', name: 'Bahamian Dollar' },
  { countryCode: 'BH', country: 'Bahrain', flag: '🇧🇭', code: 'BHD', symbol: '.د.ب', name: 'Bahraini Dinar' },
  { countryCode: 'BD', country: 'Bangladesh', flag: '🇧🇩', code: 'BDT', symbol: '৳', name: 'Bangladeshi Taka' },
  { countryCode: 'BB', country: 'Barbados', flag: '🇧🇧', code: 'BBD', symbol: 'Bds$', name: 'Barbadian Dollar' },
  { countryCode: 'BY', country: 'Belarus', flag: '🇧🇾', code: 'BYN', symbol: 'Br', name: 'Belarusian Ruble' },
  { countryCode: 'BE', country: 'Belgium', flag: '🇧🇪', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'BZ', country: 'Belize', flag: '🇧🇿', code: 'BZD', symbol: 'BZ$', name: 'Belize Dollar' },
  { countryCode: 'BJ', country: 'Benin', flag: '🇧🇯', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'BT', country: 'Bhutan', flag: '🇧🇹', code: 'BTN', symbol: 'Nu.', name: 'Bhutanese Ngultrum' },
  { countryCode: 'BO', country: 'Bolivia', flag: '🇧🇴', code: 'BOB', symbol: 'Bs.', name: 'Bolivian Boliviano' },
  { countryCode: 'BA', country: 'Bosnia and Herzegovina', flag: '🇧🇦', code: 'BAM', symbol: 'KM', name: 'Convertible Mark' },
  { countryCode: 'BW', country: 'Botswana', flag: '🇧🇼', code: 'BWP', symbol: 'P', name: 'Botswana Pula' },
  { countryCode: 'BR', country: 'Brazil', flag: '🇧🇷', code: 'BRL', symbol: 'R$', name: 'Brazilian Real' },
  { countryCode: 'BN', country: 'Brunei', flag: '🇧🇳', code: 'BND', symbol: 'B$', name: 'Brunei Dollar' },
  { countryCode: 'BG', country: 'Bulgaria', flag: '🇧🇬', code: 'BGN', symbol: 'лв', name: 'Bulgarian Lev' },
  { countryCode: 'BF', country: 'Burkina Faso', flag: '🇧🇫', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'BI', country: 'Burundi', flag: '🇧🇮', code: 'BIF', symbol: 'FBu', name: 'Burundian Franc' },
  { countryCode: 'CV', country: 'Cabo Verde', flag: '🇨🇻', code: 'CVE', symbol: 'Esc', name: 'Cape Verdean Escudo' },
  { countryCode: 'KH', country: 'Cambodia', flag: '🇰🇭', code: 'KHR', symbol: '៛', name: 'Cambodian Riel' },
  { countryCode: 'CM', country: 'Cameroon', flag: '🇨🇲', code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc' },
  { countryCode: 'CA', country: 'Canada', flag: '🇨🇦', code: 'CAD', symbol: 'C$', name: 'Canadian Dollar' },
  { countryCode: 'CF', country: 'Central African Republic', flag: '🇨🇫', code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc' },
  { countryCode: 'TD', country: 'Chad', flag: '🇹🇩', code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc' },
  { countryCode: 'CL', country: 'Chile', flag: '🇨🇱', code: 'CLP', symbol: 'CL$', name: 'Chilean Peso' },
  { countryCode: 'CN', country: 'China', flag: '🇨🇳', code: 'CNY', symbol: '¥', name: 'Chinese Yuan' },
  { countryCode: 'CO', country: 'Colombia', flag: '🇨🇴', code: 'COP', symbol: 'CO$', name: 'Colombian Peso' },
  { countryCode: 'KM', country: 'Comoros', flag: '🇰🇲', code: 'KMF', symbol: 'CF', name: 'Comorian Franc' },
  { countryCode: 'CG', country: 'Congo (Brazzaville)', flag: '🇨🇬', code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc' },
  { countryCode: 'CD', country: 'Congo (Kinshasa)', flag: '🇨🇩', code: 'CDF', symbol: 'FC', name: 'Congolese Franc' },
  { countryCode: 'CR', country: 'Costa Rica', flag: '🇨🇷', code: 'CRC', symbol: '₡', name: 'Costa Rican Colón' },
  { countryCode: 'CI', country: "Côte d'Ivoire", flag: '🇨🇮', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'HR', country: 'Croatia', flag: '🇭🇷', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'CU', country: 'Cuba', flag: '🇨🇺', code: 'CUP', symbol: '₱', name: 'Cuban Peso' },
  { countryCode: 'CY', country: 'Cyprus', flag: '🇨🇾', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'CZ', country: 'Czechia', flag: '🇨🇿', code: 'CZK', symbol: 'Kč', name: 'Czech Koruna' },
  { countryCode: 'DK', country: 'Denmark', flag: '🇩🇰', code: 'DKK', symbol: 'kr', name: 'Danish Krone' },
  { countryCode: 'DJ', country: 'Djibouti', flag: '🇩🇯', code: 'DJF', symbol: 'Fdj', name: 'Djiboutian Franc' },
  { countryCode: 'DM', country: 'Dominica', flag: '🇩🇲', code: 'XCD', symbol: 'EC$', name: 'East Caribbean Dollar' },
  { countryCode: 'DO', country: 'Dominican Republic', flag: '🇩🇴', code: 'DOP', symbol: 'RD$', name: 'Dominican Peso' },
  { countryCode: 'EC', country: 'Ecuador', flag: '🇪🇨', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'EG', country: 'Egypt', flag: '🇪🇬', code: 'EGP', symbol: 'E£', name: 'Egyptian Pound' },
  { countryCode: 'SV', country: 'El Salvador', flag: '🇸🇻', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'GQ', country: 'Equatorial Guinea', flag: '🇬🇶', code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc' },
  { countryCode: 'ER', country: 'Eritrea', flag: '🇪🇷', code: 'ERN', symbol: 'Nfk', name: 'Eritrean Nakfa' },
  { countryCode: 'EE', country: 'Estonia', flag: '🇪🇪', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'SZ', country: 'Eswatini', flag: '🇸🇿', code: 'SZL', symbol: 'E', name: 'Swazi Lilangeni' },
  { countryCode: 'ET', country: 'Ethiopia', flag: '🇪🇹', code: 'ETB', symbol: 'Br', name: 'Ethiopian Birr' },
  { countryCode: 'FJ', country: 'Fiji', flag: '🇫🇯', code: 'FJD', symbol: 'FJ$', name: 'Fijian Dollar' },
  { countryCode: 'FI', country: 'Finland', flag: '🇫🇮', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'FR', country: 'France', flag: '🇫🇷', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'GA', country: 'Gabon', flag: '🇬🇦', code: 'XAF', symbol: 'FCFA', name: 'Central African CFA Franc' },
  { countryCode: 'GM', country: 'Gambia', flag: '🇬🇲', code: 'GMD', symbol: 'D', name: 'Gambian Dalasi' },
  { countryCode: 'GE', country: 'Georgia', flag: '🇬🇪', code: 'GEL', symbol: '₾', name: 'Georgian Lari' },
  { countryCode: 'DE', country: 'Germany', flag: '🇩🇪', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'GH', country: 'Ghana', flag: '🇬🇭', code: 'GHS', symbol: '₵', name: 'Ghanaian Cedi' },
  { countryCode: 'GR', country: 'Greece', flag: '🇬🇷', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'GD', country: 'Grenada', flag: '🇬🇩', code: 'XCD', symbol: 'EC$', name: 'East Caribbean Dollar' },
  { countryCode: 'GT', country: 'Guatemala', flag: '🇬🇹', code: 'GTQ', symbol: 'Q', name: 'Guatemalan Quetzal' },
  { countryCode: 'GN', country: 'Guinea', flag: '🇬🇳', code: 'GNF', symbol: 'FG', name: 'Guinean Franc' },
  { countryCode: 'GW', country: 'Guinea-Bissau', flag: '🇬🇼', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'GY', country: 'Guyana', flag: '🇬🇾', code: 'GYD', symbol: 'G$', name: 'Guyanese Dollar' },
  { countryCode: 'HT', country: 'Haiti', flag: '🇭🇹', code: 'HTG', symbol: 'G', name: 'Haitian Gourde' },
  { countryCode: 'HN', country: 'Honduras', flag: '🇭🇳', code: 'HNL', symbol: 'L', name: 'Honduran Lempira' },
  { countryCode: 'HU', country: 'Hungary', flag: '🇭🇺', code: 'HUF', symbol: 'Ft', name: 'Hungarian Forint' },
  { countryCode: 'IS', country: 'Iceland', flag: '🇮🇸', code: 'ISK', symbol: 'kr', name: 'Icelandic Króna' },
  { countryCode: 'IN', country: 'India', flag: '🇮🇳', code: 'INR', symbol: '₹', name: 'Indian Rupee' },
  { countryCode: 'ID', country: 'Indonesia', flag: '🇮🇩', code: 'IDR', symbol: 'Rp', name: 'Indonesian Rupiah' },
  { countryCode: 'IR', country: 'Iran', flag: '🇮🇷', code: 'IRR', symbol: '﷼', name: 'Iranian Rial' },
  { countryCode: 'IQ', country: 'Iraq', flag: '🇮🇶', code: 'IQD', symbol: 'ع.د', name: 'Iraqi Dinar' },
  { countryCode: 'IE', country: 'Ireland', flag: '🇮🇪', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'IL', country: 'Israel', flag: '🇮🇱', code: 'ILS', symbol: '₪', name: 'Israeli New Shekel' },
  { countryCode: 'IT', country: 'Italy', flag: '🇮🇹', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'JM', country: 'Jamaica', flag: '🇯🇲', code: 'JMD', symbol: 'J$', name: 'Jamaican Dollar' },
  { countryCode: 'JP', country: 'Japan', flag: '🇯🇵', code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  { countryCode: 'JO', country: 'Jordan', flag: '🇯🇴', code: 'JOD', symbol: 'JD', name: 'Jordanian Dinar' },
  { countryCode: 'KZ', country: 'Kazakhstan', flag: '🇰🇿', code: 'KZT', symbol: '₸', name: 'Kazakhstani Tenge' },
  { countryCode: 'KE', country: 'Kenya', flag: '🇰🇪', code: 'KES', symbol: 'KSh', name: 'Kenyan Shilling' },
  { countryCode: 'KI', country: 'Kiribati', flag: '🇰🇮', code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  { countryCode: 'KW', country: 'Kuwait', flag: '🇰🇼', code: 'KWD', symbol: 'د.ك', name: 'Kuwaiti Dinar' },
  { countryCode: 'KG', country: 'Kyrgyzstan', flag: '🇰🇬', code: 'KGS', symbol: 'сом', name: 'Kyrgyzstani Som' },
  { countryCode: 'LA', country: 'Laos', flag: '🇱🇦', code: 'LAK', symbol: '₭', name: 'Lao Kip' },
  { countryCode: 'LV', country: 'Latvia', flag: '🇱🇻', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'LB', country: 'Lebanon', flag: '🇱🇧', code: 'LBP', symbol: 'ل.ل', name: 'Lebanese Pound' },
  { countryCode: 'LS', country: 'Lesotho', flag: '🇱🇸', code: 'LSL', symbol: 'L', name: 'Lesotho Loti' },
  { countryCode: 'LR', country: 'Liberia', flag: '🇱🇷', code: 'LRD', symbol: 'L$', name: 'Liberian Dollar' },
  { countryCode: 'LY', country: 'Libya', flag: '🇱🇾', code: 'LYD', symbol: 'ل.د', name: 'Libyan Dinar' },
  { countryCode: 'LI', country: 'Liechtenstein', flag: '🇱🇮', code: 'CHF', symbol: 'CHF', name: 'Swiss Franc' },
  { countryCode: 'LT', country: 'Lithuania', flag: '🇱🇹', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'LU', country: 'Luxembourg', flag: '🇱🇺', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'MG', country: 'Madagascar', flag: '🇲🇬', code: 'MGA', symbol: 'Ar', name: 'Malagasy Ariary' },
  { countryCode: 'MW', country: 'Malawi', flag: '🇲🇼', code: 'MWK', symbol: 'MK', name: 'Malawian Kwacha' },
  { countryCode: 'MY', country: 'Malaysia', flag: '🇲🇾', code: 'MYR', symbol: 'RM', name: 'Malaysian Ringgit' },
  { countryCode: 'MV', country: 'Maldives', flag: '🇲🇻', code: 'MVR', symbol: 'Rf', name: 'Maldivian Rufiyaa' },
  { countryCode: 'ML', country: 'Mali', flag: '🇲🇱', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'MT', country: 'Malta', flag: '🇲🇹', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'MH', country: 'Marshall Islands', flag: '🇲🇭', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'MR', country: 'Mauritania', flag: '🇲🇷', code: 'MRU', symbol: 'UM', name: 'Mauritanian Ouguiya' },
  { countryCode: 'MU', country: 'Mauritius', flag: '🇲🇺', code: 'MUR', symbol: '₨', name: 'Mauritian Rupee' },
  { countryCode: 'MX', country: 'Mexico', flag: '🇲🇽', code: 'MXN', symbol: 'MX$', name: 'Mexican Peso' },
  { countryCode: 'FM', country: 'Micronesia', flag: '🇫🇲', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'MD', country: 'Moldova', flag: '🇲🇩', code: 'MDL', symbol: 'L', name: 'Moldovan Leu' },
  { countryCode: 'MC', country: 'Monaco', flag: '🇲🇨', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'MN', country: 'Mongolia', flag: '🇲🇳', code: 'MNT', symbol: '₮', name: 'Mongolian Tögrög' },
  { countryCode: 'ME', country: 'Montenegro', flag: '🇲🇪', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'MA', country: 'Morocco', flag: '🇲🇦', code: 'MAD', symbol: 'د.م.', name: 'Moroccan Dirham' },
  { countryCode: 'MZ', country: 'Mozambique', flag: '🇲🇿', code: 'MZN', symbol: 'MT', name: 'Mozambican Metical' },
  { countryCode: 'MM', country: 'Myanmar', flag: '🇲🇲', code: 'MMK', symbol: 'K', name: 'Myanmar Kyat' },
  { countryCode: 'NA', country: 'Namibia', flag: '🇳🇦', code: 'NAD', symbol: 'N$', name: 'Namibian Dollar' },
  { countryCode: 'NR', country: 'Nauru', flag: '🇳🇷', code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  { countryCode: 'NP', country: 'Nepal', flag: '🇳🇵', code: 'NPR', symbol: 'रू', name: 'Nepalese Rupee' },
  { countryCode: 'NL', country: 'Netherlands', flag: '🇳🇱', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'NZ', country: 'New Zealand', flag: '🇳🇿', code: 'NZD', symbol: 'NZ$', name: 'New Zealand Dollar' },
  { countryCode: 'NI', country: 'Nicaragua', flag: '🇳🇮', code: 'NIO', symbol: 'C$', name: 'Nicaraguan Córdoba' },
  { countryCode: 'NE', country: 'Niger', flag: '🇳🇪', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'NG', country: 'Nigeria', flag: '🇳🇬', code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
  { countryCode: 'KP', country: 'North Korea', flag: '🇰🇵', code: 'KPW', symbol: '₩', name: 'North Korean Won' },
  { countryCode: 'MK', country: 'North Macedonia', flag: '🇲🇰', code: 'MKD', symbol: 'ден', name: 'Macedonian Denar' },
  { countryCode: 'NO', country: 'Norway', flag: '🇳🇴', code: 'NOK', symbol: 'kr', name: 'Norwegian Krone' },
  { countryCode: 'OM', country: 'Oman', flag: '🇴🇲', code: 'OMR', symbol: 'ر.ع.', name: 'Omani Rial' },
  { countryCode: 'PK', country: 'Pakistan', flag: '🇵🇰', code: 'PKR', symbol: '₨', name: 'Pakistani Rupee' },
  { countryCode: 'PW', country: 'Palau', flag: '🇵🇼', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'PS', country: 'Palestine', flag: '🇵🇸', code: 'ILS', symbol: '₪', name: 'Israeli New Shekel' },
  { countryCode: 'PA', country: 'Panama', flag: '🇵🇦', code: 'PAB', symbol: 'B/.', name: 'Panamanian Balboa' },
  { countryCode: 'PG', country: 'Papua New Guinea', flag: '🇵🇬', code: 'PGK', symbol: 'K', name: 'Papua New Guinean Kina' },
  { countryCode: 'PY', country: 'Paraguay', flag: '🇵🇾', code: 'PYG', symbol: '₲', name: 'Paraguayan Guaraní' },
  { countryCode: 'PE', country: 'Peru', flag: '🇵🇪', code: 'PEN', symbol: 'S/', name: 'Peruvian Sol' },
  { countryCode: 'PH', country: 'Philippines', flag: '🇵🇭', code: 'PHP', symbol: '₱', name: 'Philippine Peso' },
  { countryCode: 'PL', country: 'Poland', flag: '🇵🇱', code: 'PLN', symbol: 'zł', name: 'Polish Złoty' },
  { countryCode: 'PT', country: 'Portugal', flag: '🇵🇹', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'QA', country: 'Qatar', flag: '🇶🇦', code: 'QAR', symbol: 'ر.ق', name: 'Qatari Riyal' },
  { countryCode: 'RO', country: 'Romania', flag: '🇷🇴', code: 'RON', symbol: 'lei', name: 'Romanian Leu' },
  { countryCode: 'RU', country: 'Russia', flag: '🇷🇺', code: 'RUB', symbol: '₽', name: 'Russian Ruble' },
  { countryCode: 'RW', country: 'Rwanda', flag: '🇷🇼', code: 'RWF', symbol: 'FRw', name: 'Rwandan Franc' },
  { countryCode: 'KN', country: 'Saint Kitts and Nevis', flag: '🇰🇳', code: 'XCD', symbol: 'EC$', name: 'East Caribbean Dollar' },
  { countryCode: 'LC', country: 'Saint Lucia', flag: '🇱🇨', code: 'XCD', symbol: 'EC$', name: 'East Caribbean Dollar' },
  { countryCode: 'VC', country: 'Saint Vincent and the Grenadines', flag: '🇻🇨', code: 'XCD', symbol: 'EC$', name: 'East Caribbean Dollar' },
  { countryCode: 'WS', country: 'Samoa', flag: '🇼🇸', code: 'WST', symbol: 'WS$', name: 'Samoan Tālā' },
  { countryCode: 'SM', country: 'San Marino', flag: '🇸🇲', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'ST', country: 'São Tomé and Príncipe', flag: '🇸🇹', code: 'STN', symbol: 'Db', name: 'São Tomé Dobra' },
  { countryCode: 'SA', country: 'Saudi Arabia', flag: '🇸🇦', code: 'SAR', symbol: '﷼', name: 'Saudi Riyal' },
  { countryCode: 'SN', country: 'Senegal', flag: '🇸🇳', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'RS', country: 'Serbia', flag: '🇷🇸', code: 'RSD', symbol: 'дин.', name: 'Serbian Dinar' },
  { countryCode: 'SC', country: 'Seychelles', flag: '🇸🇨', code: 'SCR', symbol: 'SR', name: 'Seychellois Rupee' },
  { countryCode: 'SL', country: 'Sierra Leone', flag: '🇸🇱', code: 'SLE', symbol: 'Le', name: 'Sierra Leonean Leone' },
  { countryCode: 'SG', country: 'Singapore', flag: '🇸🇬', code: 'SGD', symbol: 'S$', name: 'Singapore Dollar' },
  { countryCode: 'SK', country: 'Slovakia', flag: '🇸🇰', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'SI', country: 'Slovenia', flag: '🇸🇮', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'SB', country: 'Solomon Islands', flag: '🇸🇧', code: 'SBD', symbol: 'SI$', name: 'Solomon Islands Dollar' },
  { countryCode: 'SO', country: 'Somalia', flag: '🇸🇴', code: 'SOS', symbol: 'Sh', name: 'Somali Shilling' },
  { countryCode: 'ZA', country: 'South Africa', flag: '🇿🇦', code: 'ZAR', symbol: 'R', name: 'South African Rand' },
  { countryCode: 'KR', country: 'South Korea', flag: '🇰🇷', code: 'KRW', symbol: '₩', name: 'South Korean Won' },
  { countryCode: 'SS', country: 'South Sudan', flag: '🇸🇸', code: 'SSP', symbol: '£', name: 'South Sudanese Pound' },
  { countryCode: 'ES', country: 'Spain', flag: '🇪🇸', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'LK', country: 'Sri Lanka', flag: '🇱🇰', code: 'LKR', symbol: 'Rs', name: 'Sri Lankan Rupee' },
  { countryCode: 'SD', country: 'Sudan', flag: '🇸🇩', code: 'SDG', symbol: 'ج.س.', name: 'Sudanese Pound' },
  { countryCode: 'SR', country: 'Suriname', flag: '🇸🇷', code: 'SRD', symbol: 'SR$', name: 'Surinamese Dollar' },
  { countryCode: 'SE', country: 'Sweden', flag: '🇸🇪', code: 'SEK', symbol: 'kr', name: 'Swedish Krona' },
  { countryCode: 'CH', country: 'Switzerland', flag: '🇨🇭', code: 'CHF', symbol: 'CHF', name: 'Swiss Franc' },
  { countryCode: 'SY', country: 'Syria', flag: '🇸🇾', code: 'SYP', symbol: '£S', name: 'Syrian Pound' },
  { countryCode: 'TW', country: 'Taiwan', flag: '🇹🇼', code: 'TWD', symbol: 'NT$', name: 'New Taiwan Dollar' },
  { countryCode: 'TJ', country: 'Tajikistan', flag: '🇹🇯', code: 'TJS', symbol: 'SM', name: 'Tajikistani Somoni' },
  { countryCode: 'TZ', country: 'Tanzania', flag: '🇹🇿', code: 'TZS', symbol: 'TSh', name: 'Tanzanian Shilling' },
  { countryCode: 'TH', country: 'Thailand', flag: '🇹🇭', code: 'THB', symbol: '฿', name: 'Thai Baht' },
  { countryCode: 'TL', country: 'Timor-Leste', flag: '🇹🇱', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'TG', country: 'Togo', flag: '🇹🇬', code: 'XOF', symbol: 'CFA', name: 'West African CFA Franc' },
  { countryCode: 'TO', country: 'Tonga', flag: '🇹🇴', code: 'TOP', symbol: 'T$', name: 'Tongan Paʻanga' },
  { countryCode: 'TT', country: 'Trinidad and Tobago', flag: '🇹🇹', code: 'TTD', symbol: 'TT$', name: 'Trinidad and Tobago Dollar' },
  { countryCode: 'TN', country: 'Tunisia', flag: '🇹🇳', code: 'TND', symbol: 'د.ت', name: 'Tunisian Dinar' },
  { countryCode: 'TR', country: 'Turkey', flag: '🇹🇷', code: 'TRY', symbol: '₺', name: 'Turkish Lira' },
  { countryCode: 'TM', country: 'Turkmenistan', flag: '🇹🇲', code: 'TMT', symbol: 'm', name: 'Turkmenistan Manat' },
  { countryCode: 'TV', country: 'Tuvalu', flag: '🇹🇻', code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  { countryCode: 'UG', country: 'Uganda', flag: '🇺🇬', code: 'UGX', symbol: 'USh', name: 'Ugandan Shilling' },
  { countryCode: 'UA', country: 'Ukraine', flag: '🇺🇦', code: 'UAH', symbol: '₴', name: 'Ukrainian Hryvnia' },
  { countryCode: 'AE', country: 'United Arab Emirates', flag: '🇦🇪', code: 'AED', symbol: 'د.إ', name: 'UAE Dirham' },
  { countryCode: 'GB', country: 'United Kingdom', flag: '🇬🇧', code: 'GBP', symbol: '£', name: 'British Pound' },
  { countryCode: 'US', country: 'United States', flag: '🇺🇸', code: 'USD', symbol: '$', name: 'US Dollar' },
  { countryCode: 'UY', country: 'Uruguay', flag: '🇺🇾', code: 'UYU', symbol: '$U', name: 'Uruguayan Peso' },
  { countryCode: 'UZ', country: 'Uzbekistan', flag: '🇺🇿', code: 'UZS', symbol: "so'm", name: 'Uzbekistani Som' },
  { countryCode: 'VU', country: 'Vanuatu', flag: '🇻🇺', code: 'VUV', symbol: 'VT', name: 'Vanuatu Vatu' },
  { countryCode: 'VA', country: 'Vatican City', flag: '🇻🇦', code: 'EUR', symbol: '€', name: 'Euro' },
  { countryCode: 'VE', country: 'Venezuela', flag: '🇻🇪', code: 'VES', symbol: 'Bs.S', name: 'Venezuelan Bolívar' },
  { countryCode: 'VN', country: 'Vietnam', flag: '🇻🇳', code: 'VND', symbol: '₫', name: 'Vietnamese Đồng' },
  { countryCode: 'YE', country: 'Yemen', flag: '🇾🇪', code: 'YER', symbol: '﷼', name: 'Yemeni Rial' },
  { countryCode: 'ZM', country: 'Zambia', flag: '🇿🇲', code: 'ZMW', symbol: 'ZK', name: 'Zambian Kwacha' },
  { countryCode: 'ZW', country: 'Zimbabwe', flag: '🇿🇼', code: 'ZiG', symbol: 'ZiG', name: 'Zimbabwe Gold' },
];

const PREFERRED_COUNTRY_BY_SYMBOL: Record<string, string> = {
  '₹': 'IN',
  '$': 'US',
  '€': 'DE',
  '£': 'GB',
  '৳': 'BD',
  '¥': 'JP',
  'A$': 'AU',
  'C$': 'CA',
  'S$': 'SG',
  'RM': 'MY',
  '﷼': 'SA',
  'د.إ': 'AE',
};

export function findCurrencyOption(
  symbol: string,
  countryCode?: string | null,
  options: CurrencyOption[] = WORLD_CURRENCIES
): CurrencyOption {
  if (countryCode) {
    const byCountry = options.find((c) => c.countryCode === countryCode);
    if (byCountry) return byCountry;
  }
  const preferredCode = PREFERRED_COUNTRY_BY_SYMBOL[symbol];
  if (preferredCode) {
    const preferred = options.find((c) => c.countryCode === preferredCode);
    if (preferred) return preferred;
  }
  return (
    options.find((c) => c.symbol === symbol) ||
    options.find((c) => c.countryCode === 'IN') ||
    options[0]
  );
}

export function filterWorldCurrencies(
  query: string,
  options: CurrencyOption[] = WORLD_CURRENCIES
): CurrencyOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter(
    (item) =>
      item.country.toLowerCase().includes(q) ||
      item.code.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      item.symbol.toLowerCase().includes(q) ||
      item.countryCode.toLowerCase() === q
  );
}
