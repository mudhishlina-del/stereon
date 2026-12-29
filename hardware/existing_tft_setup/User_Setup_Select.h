
#ifndef USER_SETUP_SELECT_H
#define USER_SETUP_SELECT_H

// ESP32-S3 N16R8
// 3.5 inch TFT SPI 480x320
// Custom configuration

#ifndef USER_SETUP_LOADED
#include "User_Setup.h"
#endif

// Display color order
#define TFT_BGR 0
#define TFT_RGB 1

// ILI9488 SPI uses 18-bit color
#if !defined(RPI_DISPLAY_TYPE) && \
    !defined(TFT_PARALLEL_8_BIT) && \
    !defined(TFT_PARALLEL_16_BIT) && \
    !defined(ESP32_PARALLEL)

  #if defined(ILI9481_DRIVER) || \
      defined(ILI9486_DRIVER) || \
      defined(ILI9488_DRIVER)
    #define SPI_18BIT_DRIVER
  #endif

#endif

// Display driver definitions
#if defined(ILI9488_DRIVER)
  #include <TFT_Drivers/ILI9488_Defines.h>
  #define TFT_DRIVER 0x9488

#elif defined(ST7796_DRIVER)
  #include <TFT_Drivers/ST7796_Defines.h>
  #define TFT_DRIVER 0x7796

#else
  #define TFT_DRIVER 0x0000
#endif

#endif
