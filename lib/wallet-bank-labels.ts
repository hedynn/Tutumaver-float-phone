import type { WalletCurrency } from "./wallet-types";

export const DEFAULT_WALLET_BANKS = {
  CNY: "中国银行",
  KRW: "신한은행",
  JPY: "三菱ＵＦＪ銀行",
  USD: "Chase",
  EUR: "BNP Paribas",
  HKD: "滙豐銀行",
  TWD: "中國信託",
  AUD: "Commonwealth Bank",
} satisfies Record<WalletCurrency, string>;

const DEFAULT_BANK_NAMES = new Map(Object.entries(DEFAULT_WALLET_BANKS));

const LOCAL_BANK_NAMES = new Map([
  ["bank of china", DEFAULT_WALLET_BANKS.CNY],
  ["china citic bank", "中信银行"],
  ["新韩银行", DEFAULT_WALLET_BANKS.KRW],
  ["新韓銀行", DEFAULT_WALLET_BANKS.KRW],
  ["shinhan bank", DEFAULT_WALLET_BANKS.KRW],
  ["kookmin bank", "KB국민은행"],
  ["国民银行", "KB국민은행"],
  ["woori bank", "우리은행"],
  ["友利银行", "우리은행"],
  ["三菱ufj银行", DEFAULT_WALLET_BANKS.JPY],
  ["三菱ufj銀行", DEFAULT_WALLET_BANKS.JPY],
  ["mufg bank", DEFAULT_WALLET_BANKS.JPY],
  ["汇丰银行", DEFAULT_WALLET_BANKS.HKD],
  ["匯豐銀行", DEFAULT_WALLET_BANKS.HKD],
  ["中国信托", DEFAULT_WALLET_BANKS.TWD],
]);

export function localWalletBankName(label: string | undefined, currency: WalletCurrency): string {
  const name = label?.trim() ?? "";
  const key = name.normalize("NFKC").toLowerCase();
  if (!key || key === "chat wallet") return DEFAULT_BANK_NAMES.get(currency) ?? currency;
  return LOCAL_BANK_NAMES.get(key) ?? name;
}

export function walletBankForCurrencyChange(label: string, from: WalletCurrency, to: WalletCurrency): string {
  const current = localWalletBankName(label, from);
  return current === DEFAULT_BANK_NAMES.get(from) ? localWalletBankName(undefined, to) : current;
}
