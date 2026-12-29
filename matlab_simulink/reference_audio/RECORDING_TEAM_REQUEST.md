# Questions for recording owner / طلبات التحقق

1. تأكدي أن Channel 1 (أول عمود في WAV) هو المايك الموجود **فعليًا يسارًا** من جهة النظر للأمام، وChannel 2 يمين، مع صورة تثبيت الجهاز والمايكات.
2. هل المايكين مسجلين بالتزامن من I2S واحد؟ أرسلي كود تسجيل ESP32-S3 أو ملف التوصيلات لو موجود.
3. كم كانت مسافة مصدر الصوت عن منتصف المايكين؟ وهل كانت ثابتة بين تسجيل الدرون من الجوال والمروحة؟
4. اتجاهات Left/Center/Right بالنسبة لأي جهة بالجهاز؟ هل قيست بزاوية معينة ولا تقريبية؟
5. هل تغيّر مستوى صوت الجوال، مسافة الصوت، أو إعداد gain بين المقاطع؟
6. إن تيسّر، 3 تسجيلات مستقلة لكل زاوية −30°، 0°، +30° بزاوية ومسافة موثقتين، نفس 14 سم بين المايكين وFs=16 kHz. ومعها تسجيلات جديدة مستقلة للدرون المشغّل والمروحة والخلفية مع تثبيت ظروف المقارنة.

**Do not overwrite current raw WAV files.** New trials must have descriptive filenames and their own README documenting angle, distance, start/end of active sound, sample-rate, volume and hardware configuration.
