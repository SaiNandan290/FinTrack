package app.fintrack.mobile;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Registered SMS header codes of Indian banks and payments banks (the part after "XX-", e.g. JD-IDFCFB-S -> IDFCFB).
 * Messages from these senders are recorded automatically. A sender that is not listed still works: a message that
 * looks like a real bank debit (masked account number + debit wording) is captured for review once, and the user can
 * tap "Always trust this sender".
 *
 * Source: community list of TRAI DLT headers for banks (github.com/abhishekjnvk, gist ad596df86a22291ccd76cf29af52b656,
 * updated Dec 2022). Banks add headers over time - add new ones here or use "Always trust this sender".
 */
final class BankHeaders {
    private BankHeaders() {}

    static final Set<String> CODES = new HashSet<>(Arrays.asList((
        // IDFC FIRST
        "IDFCFB IDFCBK IDFCCM IDFCFZ IDFCIT IDFCTS IDFCZ IDFSIT "
        // HDFC
        + "HDFCBK HDFCBA HDFCBN HDFCCC HDFCDC HDFCAL HDFCFD HDFCGC HDFCHI HDFCHL HDFCIT HDFCLI HDFCPL HDFCRD HDFCSD HDFCSE HDFCUN PAYZAP "
        // ICICI
        + "ICICIB ICICBK ICIBNK ICBANK ICICIH ICICIK ICICIL ICICTC ISRVCE "
        // SBI (transaction / UPI / card / internet-banking headers)
        + "SBIINB SBIUPI SBIPSG SBIBNK SBIATM ATMSBI SBIPAY SBIDGT SBYONO SBIOTP SBMINB SBTINB SBPINB SBHINB SBBJNB SBIQCK SBIWAL SBIPOS SBEPAY DGTBNK "
        // Axis
        + "AXISBK AXISB AXISIN AXSFIN AXSFI AXISMR AXISPR AXISSR LICCRD SMGPAY "
        // Kotak
        + "KOTAKB KOTAKP KBANKT KTKREM "
        // Yes, IndusInd, IDBI, Federal, RBL, AU, Bandhan, DBS, SC, HSBC, Citi
        + "YESBNK YESBCC YESBCM YESPAY INDUSB INDUSA INDUSO IDBIBK IDBIDL FEDBNK FEDADV "
        + "RBLBNK RBLCRD RBLCCC RATNAK AUBANK AUBMSG AUBSMS DBSBNK SCBANK FROMSC HSBCIN HSBCBK CITIBK CITIBA CITIBN "
        // Public sector
        + "PNBSMS PNBCRD PNBCCD PNBDBD BOBTXN BOBSMS BOBMSG BOBBNK BOBUPI CANBNK CAANBK UNIONB BOIIND BOIBAL "
        + "CENTBK INDBNK INBUPI IOBCHN IOBBNK IOBANK IOBATM UCOBNK MAHABK PSBANK "
        // Private / small finance / payments banks
        + "SIBSMS KVBANK KVBUPI CUBANK CUBSMS CUBUPI TMBANK TMBSMS TMBUPI KARBNK KBLBNK KTKBNK DCBBNK DCBANK EQUTAS EQBANK "
        + "UJJIVN UJVNBP JKBANK CSBBNK KAGBNK KVGBNK PAYTMB AIRBNK IPBMSG MYIPPB FINOBK FINOPB"
    ).split("\\s+")));
}
